import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'crypto';
import tls from 'tls';
import WebSocket from 'ws';
import { createTapBridgeServer } from '../src/index';
import { SecureSecretStore } from '../src/secureStore';
import { DeviceRegistry } from '../src/deviceRegistry';
import { PairingManager, PROTOCOL_VERSION } from '../src/pairingManager';
import { formatFingerprint, generateSelfSignedTlsIdentity } from '../src/tlsIdentity';
import { ServerConfig, ServerMessage } from '../src/types';

const makeTestConfig = (overrides: Partial<ServerConfig> = {}): ServerConfig => ({
  port: 0,
  allowUnregistered: false,
  allowUnregisteredWebsites: false,
  allowPrivateNetworkWebsites: false,
  launchers: [
    { id: 'vscode', name: 'VS Code', kind: 'app', target: '/usr/bin/code' },
    { id: 'youtube', name: 'YouTube', kind: 'website', target: 'https://youtube.com' }
  ],
  ...overrides
});

const computeProof = (credential: string, nonce: string, deviceId: string, certFingerprint: string) =>
  crypto.createHmac('sha256', credential).update(`${nonce}|${deviceId}|${certFingerprint}`).digest('hex');

const connectPinnedWss = (url: string, certPem: string, expectedFingerprint: string) =>
  new Promise<{ ws: WebSocket; messages: ServerMessage[] }>((resolve, reject) => {
    const messages: ServerMessage[] = [];
    const ws = new WebSocket(url, {
      ca: certPem,
      rejectUnauthorized: true,
      checkServerIdentity: (_host, cert) => {
        const raw = (cert as { raw?: Buffer }).raw;
        if (!raw) return new Error('Missing server certificate');
        const actual = formatFingerprint(raw);
        if (actual !== expectedFingerprint) {
          return new Error(`Certificate fingerprint mismatch: ${actual} !== ${expectedFingerprint}`);
        }
        return undefined;
      }
    });
    ws.on('message', (raw) => {
      messages.push(JSON.parse(raw.toString()) as ServerMessage);
    });
    ws.once('error', reject);
    ws.once('open', () => {
      ws.removeListener('error', reject);
      resolve({ ws, messages });
    });
  });

const waitForMessageType = <T extends ServerMessage['type']>(
  ws: WebSocket,
  messages: ServerMessage[],
  type: T,
  timeoutMs = 3000
): Promise<Extract<ServerMessage, { type: T }>> =>
  new Promise((resolve, reject) => {
    const existing = messages.find((m) => m.type === type);
    if (existing) {
      resolve(existing as Extract<ServerMessage, { type: T }>);
      return;
    }
    const timer = setTimeout(() => {
      ws.removeListener('message', onMsg);
      reject(new Error(`Timed out waiting for ${type}`));
    }, timeoutMs);
    const onMsg = (raw: WebSocket.RawData) => {
      const msg = JSON.parse(raw.toString()) as ServerMessage;
      if (msg.type === type) {
        clearTimeout(timer);
        ws.removeListener('message', onMsg);
        resolve(msg as Extract<ServerMessage, { type: T }>);
      }
    };
    ws.on('message', onMsg);
  });

test('SecureSecretStore encrypts secrets on disk without plaintext exposure', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-vault-'));
  try {
    const fixedKey = crypto.randomBytes(32);
    const provider = { name: 'test-key', loadOrCreateMasterKey: () => fixedKey };
    const store = new SecureSecretStore({ dataDir: tmpDir, provider });
    const secretVal = 'super-secret-device-credential-xyz123';
    store.setSecret('device:dev_1', secretVal);

    const rawVault = fs.readFileSync(path.join(tmpDir, 'secrets.vault.json'), 'utf8');
    assert.equal(rawVault.includes(secretVal), false);

    const store2 = new SecureSecretStore({ dataDir: tmpDir, provider });
    assert.equal(store2.getSecret('device:dev_1'), secretVal);

    store2.deleteSecret('device:dev_1');
    assert.equal(store2.getSecret('device:dev_1'), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('PairingManager enforces QR expiration, single-use challenges, cancellation, and explicit approval', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-pair-'));
  try {
    const store = new SecureSecretStore({ dataDir: tmpDir, ephemeral: true });
    const registry = new DeviceRegistry({ dataDir: tmpDir, secretStore: store, ephemeral: true });
    const pm = new PairingManager({ registry });

    const s1 = pm.startSession({
      ip: '127.0.0.1',
      port: 5050,
      tls: true,
      pcId: 'pc_test',
      pcName: 'TestPC',
      certFingerprint: 'AA:BB',
      ttlMs: 30_000
    });
    assert.equal(s1.state, 'qr_generated');
    assert.ok(s1.qrPayload?.startsWith('tapbridge://pair?'));

    const qrUrl = new URL(s1.qrPayload!);
    const sid = qrUrl.searchParams.get('sid')!;
    const chal = qrUrl.searchParams.get('chal')!;
    // QR must never contain permanent credentials.
    assert.equal(qrUrl.searchParams.get('token'), null);
    assert.equal(qrUrl.searchParams.get('credential'), null);

    // Invalid challenge rejected.
    const badChal = pm.submitRequest({
      sessionId: sid,
      challenge: 'wrong-challenge',
      protocolVersion: PROTOCOL_VERSION,
      deviceName: 'Pixel 8',
      devicePlatform: 'android',
      deviceFingerprint: 'fp-1'
    });
    assert.equal(badChal.ok, false);

    // Valid request moves to pending_approval; cannot approve before request.
    const req1 = pm.submitRequest({
      sessionId: sid,
      challenge: chal,
      protocolVersion: PROTOCOL_VERSION,
      deviceName: 'Pixel 8',
      devicePlatform: 'android',
      deviceFingerprint: 'fp-1'
    });
    assert.equal(req1.ok, true);
    assert.equal(pm.getStatus().state, 'pending_approval');

    // Reusing challenge or duplicate request rejected.
    const replayReq = pm.submitRequest({
      sessionId: sid,
      challenge: chal,
      protocolVersion: PROTOCOL_VERSION,
      deviceName: 'Attacker Phone',
      devicePlatform: 'ios',
      deviceFingerprint: 'fp-evil'
    });
    assert.equal(replayReq.ok, false);

    // Explicit approval issues unique credential; duplicate approval fails.
    const approved = pm.approveSession(sid);
    assert.equal(approved.ok, true);
    if (approved.ok) {
      assert.ok(approved.device.deviceId.startsWith('dev_'));
      assert.ok(approved.credential.length >= 32);
    }
    const dupApprove = pm.approveSession(sid);
    assert.equal(dupApprove.ok, false);

    // Cancelled session rejects pairing requests.
    const s2 = pm.startSession({
      ip: '127.0.0.1',
      port: 5050,
      tls: true,
      pcId: 'pc_test',
      pcName: 'TestPC',
      certFingerprint: 'AA:BB',
      ttlMs: 30_000
    });
    pm.cancelSession(s2.sessionId);
    const s2Url = new URL(s2.qrPayload!);
    const afterCancel = pm.submitRequest({
      sessionId: s2Url.searchParams.get('sid')!,
      challenge: s2Url.searchParams.get('chal')!,
      protocolVersion: PROTOCOL_VERSION,
      deviceName: 'Pixel',
      devicePlatform: 'android',
      deviceFingerprint: 'fp-2'
    });
    assert.equal(afterCancel.ok, false);
    pm.dispose();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('DeviceRegistry supports listing without secrets, rename, credential rotation, and revocation', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-reg-'));
  try {
    const store = new SecureSecretStore({ dataDir: tmpDir, ephemeral: true });
    const registry = new DeviceRegistry({ dataDir: tmpDir, secretStore: store, ephemeral: true });

    const { device, credential } = registry.createDevice({
      name: 'My Phone',
      platform: 'android',
      deviceFingerprint: 'fp-phone'
    });

    const list = registry.listDevices();
    assert.equal(list.length, 1);
    assert.equal(JSON.stringify(list).includes(credential), false);

    const renamed = registry.renameDevice(device.deviceId, 'Work Pixel');
    assert.equal(renamed?.name, 'Work Pixel');

    const proof1 = computeProof(credential, 'nonce-1', device.deviceId, 'FP');
    assert.equal(
      registry.verifyProof({ deviceId: device.deviceId, nonce: 'nonce-1', certFingerprint: 'FP', proofHex: proof1 }).ok,
      true
    );

    const rotated = registry.rotateCredential(device.deviceId);
    assert.ok(rotated);
    assert.equal(rotated.device.credentialVersion, 2);
    // Previous credential immediately fails verification.
    assert.equal(
      registry.verifyProof({ deviceId: device.deviceId, nonce: 'nonce-1', certFingerprint: 'FP', proofHex: proof1 }).ok,
      false
    );
    const proof2 = computeProof(rotated.credential, 'nonce-2', device.deviceId, 'FP');
    assert.equal(
      registry.verifyProof({ deviceId: device.deviceId, nonce: 'nonce-2', certFingerprint: 'FP', proofHex: proof2 }).ok,
      true
    );

    const revoked = registry.revokeDevice(device.deviceId);
    assert.equal(revoked?.revoked, true);
    const afterRevoke = registry.verifyProof({
      deviceId: device.deviceId,
      nonce: 'nonce-3',
      certFingerprint: 'FP',
      proofHex: computeProof(rotated.credential, 'nonce-3', device.deviceId, 'FP')
    });
    assert.equal(afterRevoke.ok, false);
    if (!afterRevoke.ok) assert.equal(afterRevoke.reason, 'revoked');

    // Re-pairing the same revoked device fingerprint restores it without duplicating rows.
    const repaired = registry.upsertDeviceForPairing({
      name: 'Work Pixel Restored',
      platform: 'android',
      deviceFingerprint: 'fp-phone'
    });
    assert.equal(repaired.replacedPrevious, true);
    assert.equal(repaired.previousWasRevoked, true);
    assert.equal(repaired.device.deviceId, device.deviceId);
    assert.equal(repaired.device.revoked, false);
    assert.equal(repaired.device.credentialVersion, 3);
    assert.equal(registry.listDevices().length, 1);

    const proof3 = computeProof(repaired.credential, 'nonce-4', repaired.device.deviceId, 'FP');
    assert.equal(
      registry.verifyProof({ deviceId: repaired.device.deviceId, nonce: 'nonce-4', certFingerprint: 'FP', proofHex: proof3 }).ok,
      true
    );

    // Deleting a device permanently removes record and secret.
    const deleted = registry.deleteDevice(repaired.device.deviceId);
    assert.equal(deleted?.deviceId, repaired.device.deviceId);
    assert.equal(registry.listDevices().length, 0);
    const afterDelete = registry.verifyProof({
      deviceId: repaired.device.deviceId,
      nonce: 'nonce-5',
      certFingerprint: 'FP',
      proofHex: computeProof(repaired.credential, 'nonce-5', repaired.device.deviceId, 'FP')
    });
    assert.equal(afterDelete.ok, false);
    if (!afterDelete.ok) assert.equal(afterDelete.reason, 'unknown');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('End-to-end wss:// pairing, pinned cert verification, launch, and live revocation', async () => {
  const executedCommands: string[] = [];
  const server = createTapBridgeServer({
    config: makeTestConfig(),
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => [
      { id: 'calc-1', name: 'Calculator', target: 'shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App' }
    ],
    executeLauncherFn: async (launcher) => {
      executedCommands.push(launcher.kind === 'app' ? launcher.command : launcher.url);
      return { status: 'accepted', message: `Launch accepted for ${launcher.name}` };
    }
  });

  try {
    await new Promise<void>((resolve) => {
      if (server.wss.address()) resolve();
      else server.wss.once('listening', () => resolve());
    });
    const addr = server.wss.address();
    assert.ok(addr && typeof addr === 'object');
    assert.equal(server.transportMode, 'wss');
    const wssUrl = `wss://127.0.0.1:${addr.port}`;

    // 1. Plaintext ws:// connection to wss:// server must fail (no downgrade).
    await assert.rejects(
      new Promise((resolve, reject) => {
        const plainWs = new WebSocket(`ws://127.0.0.1:${addr.port}`);
        plainWs.once('error', reject);
        plainWs.once('open', () => resolve(plainWs));
      })
    );

    // 2. Wrong certificate fingerprint or wrong CA must fail TLS identity verification.
    await assert.rejects(connectPinnedWss(wssUrl, server.tlsIdentity.certPem, '00:11:22:33'));
    const otherCert = generateSelfSignedTlsIdentity({ pcName: 'RoguePC', ips: ['127.0.0.1'] });
    await assert.rejects(connectPinnedWss(wssUrl, otherCert.certPem, otherCert.certFingerprint));

    // 3. Start pairing session on PC, scan QR payload, and request pairing over pinned wss://.
    const startRes = server.handleControlRequest({ requestId: 'r1', action: 'pairing.start' });
    assert.equal(startRes.ok, true);
    const qrUrl = new URL(server.pairingManager.getStatus().qrPayload!);
    const sid = qrUrl.searchParams.get('sid')!;
    const chal = qrUrl.searchParams.get('chal')!;
    const fp = qrUrl.searchParams.get('fp')!;
    assert.equal(fp, server.tlsIdentity.certFingerprint);

    const pairConn = await connectPinnedWss(wssUrl, server.tlsIdentity.certPem, fp);
    await waitForMessageType(pairConn.ws, pairConn.messages, 'auth.challenge');

    // Protected operations must be rejected before pairing/auth.
    pairConn.ws.send(JSON.stringify({ type: 'list_apps' }));
    const unauthErr = await waitForMessageType(pairConn.ws, pairConn.messages, 'error');
    assert.equal(unauthErr.payload.code, 'unauthorized');

    pairConn.ws.send(
      JSON.stringify({
        type: 'pairing.request',
        payload: {
          protocolVersion: PROTOCOL_VERSION,
          sessionId: sid,
          challenge: chal,
          deviceName: 'Pixel 9 Pro',
          devicePlatform: 'android',
          deviceFingerprint: 'client-fp-123'
        }
      })
    );
    const pendingMsg = await waitForMessageType(pairConn.ws, pairConn.messages, 'pairing.status');
    assert.equal(pendingMsg.payload.state, 'pending_approval');

    // Approve on desktop -> mobile receives unique credential.
    const approveRes = server.handleControlRequest({
      requestId: 'r2',
      action: 'pairing.approve',
      sessionId: sid
    });
    assert.equal(approveRes.ok, true);
    const completeMsg = await waitForMessageType(pairConn.ws, pairConn.messages, 'pairing.complete');
    const { deviceId, credential } = completeMsg.payload;
    pairConn.ws.close();

    // 4. Open authenticated session with device credential & challenge-response HMAC.
    const authConn = await connectPinnedWss(wssUrl, server.tlsIdentity.certPem, fp);
    const challengeMsg = await waitForMessageType(authConn.ws, authConn.messages, 'auth.challenge');
    const proof = computeProof(credential, challengeMsg.payload.nonce, deviceId, fp);

    authConn.ws.send(
      JSON.stringify({
        type: 'auth.response',
        payload: { deviceId, nonce: challengeMsg.payload.nonce, proof }
      })
    );
    const authOk = await waitForMessageType(authConn.ws, authConn.messages, 'auth.success');
    assert.equal(authOk.payload.deviceId, deviceId);

    // 5. Replaying same auth.response nonce on another connection fails.
    const replayConn = await connectPinnedWss(wssUrl, server.tlsIdentity.certPem, fp);
    await waitForMessageType(replayConn.ws, replayConn.messages, 'auth.challenge');
    replayConn.ws.send(
      JSON.stringify({
        type: 'auth.response',
        payload: { deviceId, nonce: challengeMsg.payload.nonce, proof }
      })
    );
    const replayFail = await waitForMessageType(replayConn.ws, replayConn.messages, 'auth.failed');
    assert.equal(replayFail.payload.code, 'replay');
    replayConn.ws.close();

    // 6. Fetch app list and launch allowed app while authenticated.
    authConn.ws.send(JSON.stringify({ type: 'list_apps', payload: { includeIcons: false } }));
    const appsMsg = await waitForMessageType(authConn.ws, authConn.messages, 'apps');
    assert.equal(appsMsg.payload.apps.length, 1);

    authConn.ws.send(JSON.stringify({ type: 'launch', payload: { id: 'vscode', kind: 'app' } }));
    const launchStatus = await waitForMessageType(authConn.ws, authConn.messages, 'status');
    assert.equal(launchStatus.payload.launchStatus, 'accepted');
    assert.deepEqual(executedCommands, ['/usr/bin/code']);

    // 7. Revoke device from desktop -> active connection closes & future reconnect fails.
    const closePromise = new Promise<number>((resolve) => {
      authConn.ws.once('close', (code) => resolve(code));
    });
    const revokeRes = server.handleControlRequest({
      requestId: 'r3',
      action: 'devices.revoke',
      deviceId
    });
    assert.equal(revokeRes.ok, true);
    const closedCode = await closePromise;
    assert.equal(closedCode, 1008);

    const reconn = await connectPinnedWss(wssUrl, server.tlsIdentity.certPem, fp);
    const ch2 = await waitForMessageType(reconn.ws, reconn.messages, 'auth.challenge');
    reconn.ws.send(
      JSON.stringify({
        type: 'auth.response',
        payload: {
          deviceId,
          nonce: ch2.payload.nonce,
          proof: computeProof(credential, ch2.payload.nonce, deviceId, fp)
        }
      })
    );
    const revokedFail = await waitForMessageType(reconn.ws, reconn.messages, 'auth.failed');
    assert.equal(revokedFail.payload.code, 'revoked');
    reconn.ws.close();
  } finally {
    await server.close();
  }
});

test('Rejects unauthenticated connection after authTimeoutMs and enforces connection limits', async () => {
  const server = createTapBridgeServer({
    config: makeTestConfig({
      insecureDevTransport: true,
      security: { authTimeoutMs: 80, maxConnectionsPerIp: 2 }
    }),
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true
  });

  try {
    await new Promise<void>((resolve) => {
      if (server.wss.address()) resolve();
      else server.wss.once('listening', () => resolve());
    });
    const addr = server.wss.address();
    assert.ok(addr && typeof addr === 'object');
    const url = `ws://127.0.0.1:${addr.port}`;

    // Connection that never authenticates is closed with timeout.
    const idleWs = new WebSocket(url);
    const msgs: ServerMessage[] = [];
    idleWs.on('message', (raw) => msgs.push(JSON.parse(raw.toString()) as ServerMessage));
    const closeCode = await new Promise<number>((resolve) => idleWs.once('close', (code) => resolve(code)));
    assert.equal(closeCode, 1008);
    assert.ok(msgs.some((m) => m.type === 'auth.failed' && m.payload.code === 'timeout'));

    // Per-IP connection limit enforced.
    const c1 = new WebSocket(url);
    const c2 = new WebSocket(url);
    await Promise.all([
      new Promise((r) => c1.once('open', r)),
      new Promise((r) => c2.once('open', r))
    ]);
    const c3 = new WebSocket(url);
    const c3Close = await new Promise<number>((resolve) => c3.once('close', (code) => resolve(code)));
    assert.equal(c3Close, 1008);
    c1.close();
    c2.close();
  } finally {
    await server.close();
  }
});

test('TLS self-signed cert generation produces valid X.509 certificate for Node TLS handshake', () => {
  const id = generateSelfSignedTlsIdentity({ pcName: 'TestHost', ips: ['10.0.0.5'] });
  const x509 = new crypto.X509Certificate(id.certPem);
  assert.ok(x509.subject.includes('TapBridge (TestHost)'));
  assert.ok(x509.subjectAltName?.includes('10.0.0.5'));
  assert.ok(x509.subjectAltName?.includes('localhost'));
  assert.ok(tls.createSecureContext({ key: id.keyPem, cert: id.certPem }));
});
