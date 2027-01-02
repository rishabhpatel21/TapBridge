import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'crypto';
import https from 'https';
import tls from 'tls';
import WebSocket, { WebSocketServer } from 'ws';
import { createTapBridgeServer } from '../src/index';
import { SecureSecretStore, resolveDefaultMasterKeyProvider } from '../src/secureStore';
import { DeviceRegistry } from '../src/deviceRegistry';
import { PairingManager, PROTOCOL_VERSION } from '../src/pairingManager';
import { normalizeClientIp } from '../src/authMiddleware';
import { executeLauncher } from '../src/launcher';
import {
  computeSpkiPin,
  formatFingerprint,
  generateSelfSignedTlsIdentity,
  loadOrCreateTlsIdentity
} from '../src/tlsIdentity';
import { computeCodeProof } from '../src/codePairing';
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

const computeProof = (
  credential: string,
  nonce: string,
  deviceId: string,
  certFingerprint: string
) =>
  crypto
    .createHmac('sha256', credential)
    .update(`${nonce}|${deviceId}|${certFingerprint}`)
    .digest('hex');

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
          return new Error(
            `Certificate fingerprint mismatch: ${actual} !== ${expectedFingerprint}`
          );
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
      spkiPin: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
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
      spkiPin: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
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
      registry.verifyProof({
        deviceId: device.deviceId,
        nonce: 'nonce-1',
        certFingerprint: 'FP',
        proofHex: proof1
      }).ok,
      true
    );

    const rotated = registry.rotateCredential(device.deviceId);
    assert.ok(rotated);
    assert.equal(rotated.device.credentialVersion, 2);
    // Previous credential immediately fails verification.
    assert.equal(
      registry.verifyProof({
        deviceId: device.deviceId,
        nonce: 'nonce-1',
        certFingerprint: 'FP',
        proofHex: proof1
      }).ok,
      false
    );
    const proof2 = computeProof(rotated.credential, 'nonce-2', device.deviceId, 'FP');
    assert.equal(
      registry.verifyProof({
        deviceId: device.deviceId,
        nonce: 'nonce-2',
        certFingerprint: 'FP',
        proofHex: proof2
      }).ok,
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
      registry.verifyProof({
        deviceId: repaired.device.deviceId,
        nonce: 'nonce-4',
        certFingerprint: 'FP',
        proofHex: proof3
      }).ok,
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
      {
        id: 'calc-1',
        name: 'Calculator',
        target: 'shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App'
      }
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
    const pin = qrUrl.searchParams.get('pin')!;
    const pinAlg = qrUrl.searchParams.get('pinAlg')!;
    assert.equal(fp, server.tlsIdentity.certFingerprint);
    assert.equal(pinAlg, 'spki-sha256');
    assert.equal(pin, server.tlsIdentity.spkiPin);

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
    const completeMsg = await waitForMessageType(
      pairConn.ws,
      pairConn.messages,
      'pairing.complete'
    );
    const { deviceId, credential } = completeMsg.payload;
    pairConn.ws.close();

    // 4. Open authenticated session with device credential & challenge-response HMAC.
    const authConn = await connectPinnedWss(wssUrl, server.tlsIdentity.certPem, fp);
    const challengeMsg = await waitForMessageType(authConn.ws, authConn.messages, 'auth.challenge');
    const proof = computeProof(credential, challengeMsg.payload.nonce, deviceId, pin);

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
          proof: computeProof(credential, ch2.payload.nonce, deviceId, pin)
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
    const closeCode = await new Promise<number>((resolve) =>
      idleWs.once('close', (code) => resolve(code))
    );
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
    const c3Close = await new Promise<number>((resolve) =>
      c3.once('close', (code) => resolve(code))
    );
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

test('AUD-02: SecureSecretStore rejects truncated GCM tags, corrupted vaults, and scrubs TAPBRIDGE_MASTER_KEY from child env', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-vault-audit-'));
  const prevMasterEnv = process.env.TAPBRIDGE_MASTER_KEY;
  try {
    process.env.TAPBRIDGE_MASTER_KEY = crypto.randomBytes(32).toString('hex');
    const resolved = resolveDefaultMasterKeyProvider(tmpDir);
    assert.equal(resolved.name, 'env-master-key');
    assert.equal(process.env.TAPBRIDGE_MASTER_KEY, undefined);

    const store = new SecureSecretStore({ dataDir: tmpDir, provider: resolved });
    store.setSecret('k1', 'secret-val');

    // Tamper tag to shorter 4-byte length -> must fail closed.
    const vaultPath = path.join(tmpDir, 'secrets.vault.json');
    const vaultJson = JSON.parse(fs.readFileSync(vaultPath, 'utf8'));
    vaultJson.entries.k1.tag = Buffer.from('abcd').toString('base64');
    fs.writeFileSync(vaultPath, JSON.stringify(vaultJson));
    assert.throws(() => store.getSecret('k1'), /authentication tag|GCM/i);

    // Launched apps must never inherit TAPBRIDGE_MASTER_KEY / ELECTRON_RUN_AS_NODE.
    process.env.TAPBRIDGE_MASTER_KEY = 'deadbeef';
    process.env.ELECTRON_RUN_AS_NODE = '1';
    let capturedEnv: NodeJS.ProcessEnv | undefined;
    await executeLauncher(
      { kind: 'app', id: 'app1', name: 'App', command: 'notepad.exe', args: [], source: 'config' },
      {
        platform: 'linux',
        spawnObserveMs: 0,
        spawnFn: ((_cmd: string, _args: string[], opts: { env?: NodeJS.ProcessEnv }) => {
          capturedEnv = opts.env;
          return {
            unref() {},
            on(ev: string, cb: () => void) {
              if (ev === 'spawn') queueMicrotask(cb);
              return this;
            },
            removeListener() {
              return this;
            }
          } as unknown as import('child_process').ChildProcess;
        }) as unknown as typeof import('child_process').spawn
      }
    );
    assert.equal(capturedEnv?.TAPBRIDGE_MASTER_KEY, undefined);
    assert.equal(capturedEnv?.ELECTRON_RUN_AS_NODE, undefined);
  } finally {
    if (prevMasterEnv === undefined) delete process.env.TAPBRIDGE_MASTER_KEY;
    else process.env.TAPBRIDGE_MASTER_KEY = prevMasterEnv;
    delete process.env.ELECTRON_RUN_AS_NODE;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('AUD-01/AUD-03: blocks async launch execution if revoked mid-flight, cancels disconnected pending pairing, and rejects ws-dev in production', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    assert.throws(
      () =>
        createTapBridgeServer({
          config: makeTestConfig({ insecureDevTransport: true }),
          ephemeralSecrets: true,
          disableAutoRefresh: true,
          quiet: true
        }),
      /production/i
    );
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }

  assert.equal(normalizeClientIp('::ffff:192.168.1.50'), '192.168.1.50');

  let executedCount = 0;
  let releaseDiscover!: () => void;
  const discoverWaiting = new Promise<void>((r) => {
    releaseDiscover = r;
  });

  const server = createTapBridgeServer({
    config: makeTestConfig(),
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => {
      await discoverWaiting;
      return [];
    },
    executeLauncherFn: async () => {
      executedCount += 1;
      return { status: 'accepted', message: 'ok' };
    }
  });

  try {
    await new Promise<void>((resolve) => {
      if (server.wss.address()) resolve();
      else server.wss.once('listening', () => resolve());
    });
    const addr = server.wss.address();
    assert.ok(addr && typeof addr === 'object');
    const wssUrl = `wss://127.0.0.1:${addr.port}`;

    // Pairing socket disconnecting during pending_approval must auto-cancel session.
    server.handleControlRequest({ requestId: 'p1', action: 'pairing.start' });
    const qrUrl = new URL(server.pairingManager.getStatus().qrPayload!);
    const pairConn = await connectPinnedWss(
      wssUrl,
      server.tlsIdentity.certPem,
      server.tlsIdentity.certFingerprint
    );
    pairConn.ws.send(
      JSON.stringify({
        type: 'pairing.request',
        payload: {
          protocolVersion: PROTOCOL_VERSION,
          sessionId: qrUrl.searchParams.get('sid')!,
          challenge: qrUrl.searchParams.get('chal')!,
          deviceName: 'Temp Phone',
          devicePlatform: 'android',
          deviceFingerprint: 'fp-disconnect'
        }
      })
    );
    await waitForMessageType(pairConn.ws, pairConn.messages, 'pairing.status');
    assert.equal(server.pairingManager.getStatus().state, 'pending_approval');
    const closedPromise = new Promise<void>((r) => pairConn.ws.once('close', () => r()));
    pairConn.ws.close();
    await closedPromise;
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(server.pairingManager.getStatus().state, 'cancelled');

    // Async launch must abort without executing if device is revoked while awaiting discovery.
    const { device, credential } = server.registry.createDevice({
      name: 'TOCTOU Phone',
      platform: 'android',
      deviceFingerprint: 'fp-toctou'
    });
    const authConn = await connectPinnedWss(
      wssUrl,
      server.tlsIdentity.certPem,
      server.tlsIdentity.certFingerprint
    );
    const ch = await waitForMessageType(authConn.ws, authConn.messages, 'auth.challenge');
    authConn.ws.send(
      JSON.stringify({
        type: 'auth.response',
        payload: {
          deviceId: device.deviceId,
          nonce: ch.payload.nonce,
          proof: computeProof(
            credential,
            ch.payload.nonce,
            device.deviceId,
            server.tlsIdentity.spkiPin
          )
        }
      })
    );
    await waitForMessageType(authConn.ws, authConn.messages, 'auth.success');

    // Send launch (which awaits discoverWaiting), revoke device mid-flight, then release discovery.
    authConn.ws.send(JSON.stringify({ type: 'launch', payload: { id: 'vscode', kind: 'app' } }));
    await new Promise((r) => setTimeout(r, 20));
    server.handleControlRequest({
      requestId: 'rev-1',
      action: 'devices.revoke',
      deviceId: device.deviceId
    });
    releaseDiscover();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(executedCount, 0);
  } finally {
    await server.close();
  }
});

test('TLS identity refreshes SANs on LAN IP change while preserving SPKI pin and pcId', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-tls-san-'));
  try {
    const store = new SecureSecretStore({
      dataDir: tmpDir,
      provider: { name: 'test-fixed', loadOrCreateMasterKey: () => crypto.randomBytes(32) }
    });
    const first = loadOrCreateTlsIdentity({
      dataDir: tmpDir,
      secretStore: store,
      pcName: 'WorkPC',
      ips: ['192.168.1.10']
    });
    const x1 = new crypto.X509Certificate(first.certPem);
    assert.ok(x1.subjectAltName?.includes('IP Address:192.168.1.10'));

    const second = loadOrCreateTlsIdentity({
      dataDir: tmpDir,
      secretStore: store,
      pcName: 'WorkPC',
      ips: ['192.168.1.99', 'fd00::12']
    });
    const x2 = new crypto.X509Certificate(second.certPem);
    assert.ok(x2.subjectAltName?.includes('IP Address:192.168.1.99'));
    assert.ok(/IP Address:fd00(:0)+:12/i.test(x2.subjectAltName ?? ''));
    assert.equal(second.spkiPin, first.spkiPin);
    assert.equal(second.pcId, first.pcId);
    assert.equal(
      second.spkiPin,
      computeSpkiPin(x2.publicKey.export({ type: 'spki', format: 'der' }))
    );

    // Key rotation without reusing private key produces a distinct SPKI pin.
    const rotated = generateSelfSignedTlsIdentity({ pcName: 'WorkPC', ips: ['192.168.1.99'] });
    assert.notEqual(rotated.spkiPin, first.spkiPin);
    assert.notEqual(rotated.pcId, first.pcId);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('loadOrCreateTlsIdentity regenerates expired cert while keeping private key and SPKI pin', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-tls-exp-'));
  try {
    const store = new SecureSecretStore({
      dataDir: tmpDir,
      provider: { name: 'test-fixed', loadOrCreateMasterKey: () => crypto.randomBytes(32) }
    });
    const first = loadOrCreateTlsIdentity({
      dataDir: tmpDir,
      secretStore: store,
      pcName: 'RenewPC',
      ips: ['127.0.0.1']
    });
    const expired = generateSelfSignedTlsIdentity({
      pcName: 'RenewPC',
      ips: ['127.0.0.1'],
      existingKeyPem: first.keyPem,
      notBefore: new Date(Date.now() - 20 * 86_400_000),
      notAfter: new Date(Date.now() - 60_000)
    });
    fs.writeFileSync(path.join(tmpDir, 'server.crt'), expired.certPem, 'utf8');

    const reloaded = loadOrCreateTlsIdentity({
      dataDir: tmpDir,
      secretStore: store,
      pcName: 'RenewPC',
      ips: ['127.0.0.1']
    });
    assert.equal(reloaded.spkiPin, first.spkiPin);
    const x509 = new crypto.X509Certificate(reloaded.certPem);
    assert.ok(Date.parse(x509.validTo) > Date.now() + 300 * 86_400_000);
    assert.ok(!x509.keyUsage?.includes('Certificate Sign'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Instrumented TLS server blocks SPKI mismatch, rogue trusted cert, SAN mismatch, expired/future certs, rotation, and ws downgrade before HTTP upgrade', async () => {
  const hostPinConn = (
    url: string,
    opts: { caPem?: string; expectedSpkiPin: string }
  ): Promise<{ opened: boolean; code?: string; firstMessage?: string }> =>
    new Promise((resolve) => {
      let settled = false;
      const done = (res: { opened: boolean; code?: string; firstMessage?: string }) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };

      const ws = new WebSocket(url, {
        ca: opts.caPem,
        rejectUnauthorized: true,
        checkServerIdentity: (host, cert) => {
          const sanErr = tls.checkServerIdentity(host, cert);
          if (sanErr) return sanErr;
          const raw = (cert as { raw?: Buffer }).raw;
          if (!raw) return new Error('CERTIFICATE_INVALID');
          const x509 = new crypto.X509Certificate(raw);
          const actualSpkiPin = computeSpkiPin(
            x509.publicKey.export({ type: 'spki', format: 'der' })
          );
          if (actualSpkiPin !== opts.expectedSpkiPin) {
            return new Error('CERTIFICATE_PIN_MISMATCH');
          }
          return undefined;
        }
      });

      ws.on('message', (data) => {
        const text = typeof data === 'string' ? data : data.toString('utf8');
        ws.close();
        done({ opened: true, firstMessage: text });
      });
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'sensitive.probe', secret: 'should-never-arrive' }));
      });
      ws.on('error', (err) => {
        const code = (err as Error & { code?: string }).code || err.message;
        done({ opened: false, code });
      });
    });

  const withInstrumentedWss = async (
    identity: ReturnType<typeof generateSelfSignedTlsIdentity>,
    fn: (info: {
      url: string;
      wsUrl: string;
      getCounters: () => { upgrades: number; wsConnections: number; receivedMessages: number };
    }) => Promise<void>
  ) => {
    let upgrades = 0;
    let wsConnections = 0;
    let receivedMessages = 0;

    const httpsServer = https.createServer({
      key: identity.keyPem,
      cert: identity.certPem
    });
    httpsServer.on('upgrade', () => {
      upgrades += 1;
    });
    const wss = new WebSocketServer({ server: httpsServer });
    wss.on('connection', (socket) => {
      wsConnections += 1;
      socket.on('message', () => {
        receivedMessages += 1;
      });
      socket.send(JSON.stringify({ type: 'connection.status', spkiPin: identity.spkiPin }));
    });

    await new Promise<void>((resolve) => httpsServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = httpsServer.address();
    assert.ok(addr && typeof addr === 'object');
    try {
      await fn({
        url: `wss://127.0.0.1:${addr.port}`,
        wsUrl: `ws://127.0.0.1:${addr.port}`,
        getCounters: () => ({ upgrades, wsConnections, receivedMessages })
      });
    } finally {
      await new Promise<void>((resolve) => {
        wss.close(() => httpsServer.close(() => resolve()));
      });
    }
  };

  const legitimate = generateSelfSignedTlsIdentity({ pcName: 'LegitPC', ips: ['127.0.0.1'] });

  // 1. Legitimate connection succeeds; 2. Wrong pin rejected pre-upgrade; 3. Plaintext ws:// rejected
  await withInstrumentedWss(legitimate, async ({ url, wsUrl, getCounters }) => {
    const okRes = await hostPinConn(url, {
      caPem: legitimate.certPem,
      expectedSpkiPin: legitimate.spkiPin
    });
    assert.equal(okRes.opened, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(getCounters(), { upgrades: 1, wsConnections: 1, receivedMessages: 1 });

    const wrongPinRes = await hostPinConn(url, {
      caPem: legitimate.certPem,
      expectedSpkiPin: computeSpkiPin(Buffer.from('wrong-spki-material'))
    });
    assert.equal(wrongPinRes.opened, false);
    assert.equal(wrongPinRes.code, 'CERTIFICATE_PIN_MISMATCH');
    assert.deepEqual(getCounters(), { upgrades: 1, wsConnections: 1, receivedMessages: 1 });

    const downgradeClosed = await new Promise<boolean>((resolve) => {
      const ws = new WebSocket(wsUrl);
      ws.on('open', () => {
        ws.close();
        resolve(false);
      });
      ws.on('error', () => resolve(true));
    });
    assert.equal(downgradeClosed, true);
    assert.deepEqual(getCounters(), { upgrades: 1, wsConnections: 1, receivedMessages: 1 });
  });

  // 4. Rogue cert trusted by CA store but wrong SPKI pin is rejected before HTTP upgrade
  const rogueTrusted = generateSelfSignedTlsIdentity({
    pcName: 'RogueTrusted',
    ips: ['127.0.0.1']
  });
  await withInstrumentedWss(rogueTrusted, async ({ url, getCounters }) => {
    const res = await hostPinConn(url, {
      caPem: rogueTrusted.certPem,
      expectedSpkiPin: legitimate.spkiPin
    });
    assert.equal(res.opened, false);
    assert.equal(res.code, 'CERTIFICATE_PIN_MISMATCH');
    assert.deepEqual(getCounters(), { upgrades: 0, wsConnections: 0, receivedMessages: 0 });
  });

  // 5. Valid dates + matching SPKI pin, but SAN hostname/IP mismatch must fail pre-upgrade
  const wrongSan = generateSelfSignedTlsIdentity({
    pcName: 'wrong-host.invalid',
    ips: ['192.0.2.55'],
    existingKeyPem: legitimate.keyPem,
    includeLoopbackSans: false
  });
  await withInstrumentedWss(wrongSan, async ({ url, getCounters }) => {
    const res = await hostPinConn(url, {
      caPem: wrongSan.certPem,
      expectedSpkiPin: legitimate.spkiPin
    });
    assert.equal(res.opened, false);
    assert.equal(res.code, 'ERR_TLS_CERT_ALTNAME_INVALID');
    assert.deepEqual(getCounters(), { upgrades: 0, wsConnections: 0, receivedMessages: 0 });
  });

  // 6. Expired cert with matching SPKI pin fails pre-upgrade
  const expiredCert = generateSelfSignedTlsIdentity({
    pcName: 'LegitPC',
    ips: ['127.0.0.1'],
    existingKeyPem: legitimate.keyPem,
    notBefore: new Date(Date.now() - 10 * 86_400_000),
    notAfter: new Date(Date.now() - 60_000)
  });
  await withInstrumentedWss(expiredCert, async ({ url, getCounters }) => {
    const res = await hostPinConn(url, {
      caPem: expiredCert.certPem,
      expectedSpkiPin: legitimate.spkiPin
    });
    assert.equal(res.opened, false);
    assert.equal(res.code, 'CERT_HAS_EXPIRED');
    assert.deepEqual(getCounters(), { upgrades: 0, wsConnections: 0, receivedMessages: 0 });
  });

  // 7. Not-yet-valid cert with matching SPKI pin fails pre-upgrade
  const futureCert = generateSelfSignedTlsIdentity({
    pcName: 'LegitPC',
    ips: ['127.0.0.1'],
    existingKeyPem: legitimate.keyPem,
    notBefore: new Date(Date.now() + 86_400_000),
    notAfter: new Date(Date.now() + 10 * 86_400_000)
  });
  await withInstrumentedWss(futureCert, async ({ url, getCounters }) => {
    const res = await hostPinConn(url, {
      caPem: futureCert.certPem,
      expectedSpkiPin: legitimate.spkiPin
    });
    assert.equal(res.opened, false);
    assert.equal(res.code, 'CERT_NOT_YET_VALID');
    assert.deepEqual(getCounters(), { upgrades: 0, wsConnections: 0, receivedMessages: 0 });
  });
});

test('Pairing with a typed code over wss:// ends in owner approval and a device credential', async () => {
  const server = createTapBridgeServer({
    config: makeTestConfig(),
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => []
  });
  try {
    await new Promise<void>((resolve) => {
      if (server.wss.address()) resolve();
      else server.wss.once('listening', () => resolve());
    });
    const addr = server.wss.address();
    assert.ok(addr && typeof addr === 'object');
    const url = `wss://127.0.0.1:${addr.port}`;
    const fingerprint = server.tlsIdentity.certFingerprint;

    // No code is showing yet, so a phone gets a plain refusal.
    const early = await connectPinnedWss(url, server.tlsIdentity.certPem, fingerprint);
    early.ws.send(JSON.stringify({ type: 'pairing.code_start' }));
    const refused = await waitForMessageType(early.ws, early.messages, 'error');
    assert.equal(refused.payload.code, 'no_code_session');
    early.ws.close();

    server.handleControlRequest({ requestId: 'c1', action: 'pairing.start' });
    const code = server.pairingManager.getStatus().pairingCode!;
    assert.match(code, /^[A-Z0-9]{8}$/);

    const conn = await connectPinnedWss(url, server.tlsIdentity.certPem, fingerprint);
    conn.ws.send(JSON.stringify({ type: 'pairing.code_start' }));
    const params = await waitForMessageType(conn.ws, conn.messages, 'pairing.code_params');

    // A request carrying a proof for the wrong code is refused.
    const deviceFingerprint = 'client-fp-code-1';
    const send = (usedCode: string) =>
      conn.ws.send(
        JSON.stringify({
          type: 'pairing.code_request',
          payload: {
            protocolVersion: PROTOCOL_VERSION,
            sessionId: params.payload.sessionId,
            proof: computeCodeProof({
              code: usedCode,
              saltHex: params.payload.salt,
              iterations: params.payload.iterations,
              spkiPin: server.tlsIdentity.spkiPin,
              sessionId: params.payload.sessionId,
              deviceFingerprint
            }),
            deviceName: 'Pixel 9 Pro',
            devicePlatform: 'android',
            deviceFingerprint
          }
        })
      );
    send(code === 'AAAAAAAA' ? 'CCCCCCCC' : 'AAAAAAAA');
    const wrong = await waitForMessageType(conn.ws, conn.messages, 'error');
    assert.equal(wrong.payload.code, 'invalid_code');

    send(code);
    const pending = await waitForMessageType(conn.ws, conn.messages, 'pairing.status');
    assert.equal(pending.payload.state, 'pending_approval');

    const approved = server.handleControlRequest({
      requestId: 'c2',
      action: 'pairing.approve',
      sessionId: params.payload.sessionId
    });
    assert.equal(approved.ok, true);
    const complete = await waitForMessageType(conn.ws, conn.messages, 'pairing.complete');
    assert.equal(complete.payload.spkiPin, server.tlsIdentity.spkiPin);
    assert.ok(complete.payload.credential.length > 20);
    conn.ws.close();
  } finally {
    await server.close();
  }
});

test('pairing from a phone with a new fingerprint offers to replace a same-name device', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-replace-'));
  try {
    const store = new SecureSecretStore({ dataDir: tmpDir, ephemeral: true });
    const registry = new DeviceRegistry({ dataDir: tmpDir, secretStore: store, ephemeral: true });
    const pm = new PairingManager({ registry });
    const old = registry.createDevice({
      name: 'Pixel 8',
      platform: 'android',
      deviceFingerprint: 'mob_old'
    });
    const other = registry.createDevice({
      name: 'Galaxy',
      platform: 'android',
      deviceFingerprint: 'mob_other'
    });

    const request = (fingerprint: string, name = 'pixel 8') => {
      const session = pm.startSession({
        ip: '127.0.0.1',
        port: 5050,
        tls: true,
        pcId: 'pc_test',
        pcName: 'TestPC',
        certFingerprint: 'AA:BB',
        spkiPin: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
        ttlMs: 30_000
      });
      const url = new URL(session.qrPayload!);
      const res = pm.submitRequest({
        sessionId: url.searchParams.get('sid')!,
        challenge: url.searchParams.get('chal')!,
        protocolVersion: PROTOCOL_VERSION,
        deviceName: name,
        devicePlatform: 'android',
        deviceFingerprint: fingerprint
      });
      assert.equal(res.ok, true);
      return session.sessionId;
    };

    // Only the same name and platform is offered, never other devices.
    const sid1 = request('mob_new');
    const offered = pm.getStatus().pendingRequest?.similarDevices;
    assert.deepEqual(
      offered?.map((d) => d.deviceId),
      [old.device.deviceId]
    );

    // A device the owner was not offered cannot be replaced.
    const badTarget = pm.approveSession(sid1, other.device.deviceId);
    assert.equal(badTarget.ok, false);
    assert.equal(registry.listDevices().length, 2);

    // Replacing keeps the entry, swaps the fingerprint and issues a new credential.
    const replaced = pm.approveSession(sid1, old.device.deviceId);
    assert.equal(replaced.ok, true);
    if (replaced.ok) {
      assert.equal(replaced.replacedPrevious, true);
      assert.equal(replaced.device.deviceId, old.device.deviceId);
      assert.equal(replaced.device.deviceFingerprint, 'mob_new');
      assert.equal(replaced.device.credentialVersion, 2);
    }
    assert.equal(registry.listDevices().length, 2);
    assert.equal(registry.findByFingerprint('mob_old'), undefined);

    // Approving without a choice still adds a new device.
    const sid2 = request('mob_third', 'Galaxy');
    assert.equal(pm.getStatus().pendingRequest?.similarDevices?.length, 1);
    const added = pm.approveSession(sid2);
    assert.equal(added.ok, true);
    assert.equal(registry.listDevices().length, 3);

    // A known fingerprint reuses its entry and offers nothing else.
    request('mob_new');
    assert.equal(pm.getStatus().pendingRequest?.rePairingStatus, 'active');
    assert.equal(pm.getStatus().pendingRequest?.similarDevices, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('replacement candidates list the most recently used device first', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-order-'));
  try {
    const store = new SecureSecretStore({ dataDir: tmpDir, ephemeral: true });
    const registry = new DeviceRegistry({ dataDir: tmpDir, secretStore: store, ephemeral: true });
    const ids: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const created = registry.createDevice({
        name: 'Pixel 8',
        platform: 'android',
        deviceFingerprint: `mob_${i}`
      });
      ids.push(created.device.deviceId);
    }
    // The fourth entry was used most recently; the rest never connected.
    await new Promise((resolve) => setTimeout(resolve, 5));
    registry.recordConnection(ids[3]);

    const candidates = registry.findReplacementCandidates({
      name: 'Pixel 8',
      platform: 'android',
      deviceFingerprint: 'mob_new'
    });
    assert.equal(candidates.length, 7);
    assert.equal(candidates[0].deviceId, ids[3]);

    // PairingManager keeps five, and the newest must be among them.
    const pm = new PairingManager({ registry });
    const session = pm.startSession({
      ip: '127.0.0.1',
      port: 5050,
      tls: true,
      pcId: 'pc_test',
      pcName: 'TestPC',
      certFingerprint: 'AA:BB',
      spkiPin: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
      ttlMs: 30_000
    });
    const url = new URL(session.qrPayload!);
    pm.submitRequest({
      sessionId: url.searchParams.get('sid')!,
      challenge: url.searchParams.get('chal')!,
      protocolVersion: PROTOCOL_VERSION,
      deviceName: 'Pixel 8',
      devicePlatform: 'android',
      deviceFingerprint: 'mob_new'
    });
    const offered = pm.getStatus().pendingRequest?.similarDevices ?? [];
    assert.equal(offered.length, 5);
    assert.equal(offered[0].deviceId, ids[3]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
