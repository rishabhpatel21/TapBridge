import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'crypto';
import WebSocket from 'ws';
import { createTapBridgeServer, loadConfig, parseClientMessage } from '../src/index';
import { ResolvedLauncher } from '../src/launcher';
import { ServerConfig, ServerMessage } from '../src/types';

const openClient = (url: string) =>
  new Promise<{ ws: WebSocket; messages: ServerMessage[] }>((resolve, reject) => {
    const messages: ServerMessage[] = [];
    const ws = new WebSocket(url);
    ws.on('message', (raw) => {
      messages.push(JSON.parse(raw.toString()) as ServerMessage);
    });
    ws.once('error', reject);
    ws.once('open', () => {
      ws.removeListener('error', reject);
      resolve({ ws, messages });
    });
  });

const waitForNextMessage = (ws: WebSocket, predicate?: (msg: ServerMessage) => boolean) =>
  new Promise<ServerMessage>((resolve, reject) => {
    const onErr = (err: Error) => {
      ws.removeListener('message', onMsg);
      reject(err);
    };
    const onMsg = (raw: WebSocket.RawData) => {
      const msg = JSON.parse(raw.toString()) as ServerMessage;
      if (!predicate || predicate(msg)) {
        ws.removeListener('error', onErr);
        ws.removeListener('message', onMsg);
        resolve(msg);
      }
    };
    ws.once('error', onErr);
    ws.on('message', onMsg);
  });

const sendAndWait = (
  ws: WebSocket,
  payload: unknown,
  predicate?: (msg: ServerMessage) => boolean
) => {
  const p = waitForNextMessage(ws, predicate);
  ws.send(JSON.stringify(payload));
  return p;
};

const testConfig: ServerConfig = {
  port: 0,
  insecureDevTransport: true,
  allowUnregistered: false,
  allowUnregisteredWebsites: false,
  allowPrivateNetworkWebsites: false,
  launchers: [
    { id: 'vscode', name: 'VS Code', kind: 'app', target: '/usr/bin/code' },
    { id: 'youtube', name: 'YouTube', kind: 'website', target: 'https://youtube.com' }
  ]
};

test('loadConfig rejects malformed configs, duplicate IDs, and invalid configured URLs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-cfg-'));
  try {
    const dupPath = path.join(tmpDir, 'dup.json');
    fs.writeFileSync(
      dupPath,
      JSON.stringify({
        port: 5050,
        launchers: [
          { id: 'same', name: 'A', kind: 'app', target: 'a' },
          { id: 'same', name: 'B', kind: 'app', target: 'b' }
        ]
      })
    );
    assert.throws(() => loadConfig(dupPath), /Duplicate launcher id/);

    const badUrlPath = path.join(tmpDir, 'badurl.json');
    fs.writeFileSync(
      badUrlPath,
      JSON.stringify({
        port: 5050,
        launchers: [{ id: 'bad', name: 'Bad', kind: 'website', target: 'javascript:alert(1)' }]
      })
    );
    assert.throws(() => loadConfig(badUrlPath), /Invalid website URL/);

    const okPath = path.join(tmpDir, 'ok.json');
    fs.writeFileSync(
      okPath,
      JSON.stringify({
        port: 5050,
        allowUnregistered: true,
        launchers: [{ id: 'yt', name: 'YT', kind: 'website', target: 'https://youtube.com' }]
      })
    );
    const loaded = loadConfig(okPath);
    assert.equal(loaded.allowUnregistered, false);
    assert.equal(loaded.allowUnregisteredWebsites, true);
    assert.equal(loaded.allowPrivateNetworkWebsites, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('parseClientMessage rejects invalid launch schemas before execution layer', () => {
  assert.equal(parseClientMessage({ type: 'unknown' }).ok, false);
  assert.equal(
    parseClientMessage({ type: 'launch', payload: { kind: 'shell', target: 'x' } }).ok,
    false
  );
  assert.equal(parseClientMessage({ type: 'launch', payload: { kind: 'website' } }).ok, false);
  assert.equal(
    parseClientMessage({ type: 'launch', payload: { kind: 'app', id: 'vscode' } }).ok,
    true
  );
  assert.equal(
    parseClientMessage({ type: 'pairing.request', payload: { protocolVersion: 2 } }).ok,
    false
  );
});

test('parseClientMessage accepts a launch request id and rejects bad ones', () => {
  const launchWith = (requestId: unknown) =>
    parseClientMessage({ type: 'launch', payload: { kind: 'app', id: 'vscode', requestId } });
  const ok = launchWith('req-1');
  assert.equal(ok.ok, true);
  if (ok.ok && ok.message.type === 'launch') assert.equal(ok.message.payload.requestId, 'req-1');
  const none = parseClientMessage({ type: 'launch', payload: { kind: 'app', id: 'vscode' } });
  assert.equal(none.ok, true);
  if (none.ok && none.message.type === 'launch') {
    assert.equal('requestId' in none.message.payload, false);
  }
  assert.equal(launchWith('x'.repeat(64)).ok, true);
  assert.equal(launchWith('x'.repeat(65)).ok, false);
  assert.equal(launchWith('').ok, false);
  assert.equal(launchWith(42).ok, false);
  assert.equal(launchWith({ a: 1 }).ok, false);
  assert.equal(launchWith('has space').ok, false);
  assert.equal(launchWith('semi;colon').ok, false);
});

test('WebSocket integration: device auth, launcher authorization, target override protection, and status reporting', async () => {
  const executed: ResolvedLauncher[] = [];
  let nextMode: 'accepted' | 'unknown' | 'failed' = 'accepted';

  const server = createTapBridgeServer({
    config: testConfig,
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => [
      {
        id: 'calc-123',
        name: 'Calculator',
        target: 'shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App'
      }
    ],
    executeLauncherFn: async (launcher) => {
      executed.push(launcher);
      if (nextMode === 'failed') {
        return { status: 'failed', code: 'ENOENT', message: 'Executable not found' };
      }
      if (nextMode === 'unknown') {
        return { status: 'unknown', message: `Delegated ${launcher.name} to OS shell` };
      }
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
    const url = `ws://127.0.0.1:${addr.port}`;

    // Create a paired device credential via DeviceRegistry.
    const { device, credential } = server.registry.createDevice({
      name: 'Integration Test Phone',
      platform: 'android',
      deviceFingerprint: 'test-fp'
    });

    const { ws, messages } = await openClient(url);
    const challengeMsg =
      messages.find((m) => m.type === 'auth.challenge') ??
      (await waitForNextMessage(ws, (m) => m.type === 'auth.challenge'));
    assert.equal(challengeMsg.type, 'auth.challenge');
    if (challengeMsg.type !== 'auth.challenge') return;

    // 1. Unauthenticated launch rejected before authentication.
    const unauth = await sendAndWait(ws, {
      type: 'launch',
      payload: { id: 'vscode', kind: 'app', target: '/usr/bin/code' }
    });
    assert.equal(unauth.type, 'error');
    if (unauth.type === 'error') assert.equal(unauth.payload.code, 'unauthorized');
    assert.equal(executed.length, 0);

    // 2. Authenticate with HMAC proof.
    const proof = crypto
      .createHmac('sha256', credential)
      .update(`${challengeMsg.payload.nonce}|${device.deviceId}|${challengeMsg.payload.spkiPin}`)
      .digest('hex');
    const authRes = await sendAndWait(ws, {
      type: 'auth.response',
      payload: { deviceId: device.deviceId, nonce: challengeMsg.payload.nonce, proof }
    });
    assert.equal(authRes.type, 'auth.success');

    // 3. Authenticated unknown launcher ID rejected.
    const unknownId = await sendAndWait(ws, {
      type: 'launch',
      payload: { id: 'does-not-exist', kind: 'app', target: 'calc.exe', requestId: 'req-rej' }
    });
    assert.equal(unknownId.type, 'error');
    if (unknownId.type === 'error') assert.equal(unknownId.payload.requestId, 'req-rej');
    assert.equal(executed.length, 0);

    // 4. Unregistered website rejected when allowUnregisteredWebsites is false.
    const unregWeb = await sendAndWait(ws, {
      type: 'launch',
      payload: { id: 'web-custom', kind: 'website', target: 'https://example.com' }
    });
    assert.equal(unregWeb.type, 'error');
    assert.equal(executed.length, 0);

    // 5. Client-provided target cannot override configured launcher target.
    const validApp = await sendAndWait(ws, {
      type: 'launch',
      payload: {
        id: 'vscode',
        kind: 'app',
        target: 'C:\\Windows\\notepad.exe',
        requestId: 'req-ok'
      }
    });
    assert.equal(validApp.type, 'status');
    if (validApp.type === 'status') {
      assert.equal(validApp.payload.requestId, 'req-ok');
      assert.equal(validApp.payload.ok, true);
      assert.equal(validApp.payload.launchStatus, 'accepted');
    }
    assert.equal(executed.length, 1);
    assert.equal(executed[0].kind, 'app');
    if (executed[0].kind === 'app') {
      assert.equal(executed[0].command, '/usr/bin/code');
    }

    // 6. Shell-delegated unknown launchStatus propagated cleanly.
    nextMode = 'unknown';
    const delegatedApp = await sendAndWait(ws, {
      type: 'launch',
      payload: { id: 'calc-123', kind: 'app' }
    });
    assert.equal(delegatedApp.type, 'status');
    if (delegatedApp.type === 'status') {
      // An older phone sends no request id and must get a reply without one.
      assert.equal('requestId' in delegatedApp.payload, false);
      assert.equal(delegatedApp.payload.launchStatus, 'unknown');
    }

    // 7. Execution failure returns WebSocket error rather than false success.
    nextMode = 'failed';
    const failedApp = await sendAndWait(ws, {
      type: 'launch',
      payload: { id: 'vscode', kind: 'app', requestId: 'req-fail' }
    });
    assert.equal(failedApp.type, 'error');
    if (failedApp.type === 'error') {
      assert.equal(failedApp.payload.requestId, 'req-fail');
      assert.equal(failedApp.payload.message, 'Executable not found');
    }

    // 8. Invalid message payload never reaches execution layer.
    const invalidSchema = await sendAndWait(ws, {
      type: 'launch',
      payload: { kind: 'invalid' }
    });
    assert.equal(invalidSchema.type, 'error');
    assert.equal(executed.length, 3);

    // 8b. A malformed request id is rejected by the schema and never executes.
    const badRequestId = await sendAndWait(ws, {
      type: 'launch',
      payload: { id: 'vscode', kind: 'app', requestId: 'x'.repeat(65) }
    });
    assert.equal(badRequestId.type, 'error');
    assert.equal(executed.length, 3);

    ws.close();
  } finally {
    await server.close();
  }
});

test('WebSocket integration: a 12-tile scene sent with 300 ms gaps is never rate limited', async () => {
  const SCENE_TILE_COUNT = 12;
  const SCENE_GAP_MS = 300;
  let executed = 0;

  const server = createTapBridgeServer({
    config: testConfig,
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => [],
    executeLauncherFn: async (launcher) => {
      executed += 1;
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

    const { device, credential } = server.registry.createDevice({
      name: 'Scene Test Phone',
      platform: 'android',
      deviceFingerprint: 'scene-fp'
    });
    const { ws, messages } = await openClient(`ws://127.0.0.1:${addr.port}`);
    const challenge =
      messages.find((m) => m.type === 'auth.challenge') ??
      (await waitForNextMessage(ws, (m) => m.type === 'auth.challenge'));
    assert.equal(challenge.type, 'auth.challenge');
    if (challenge.type !== 'auth.challenge') return;

    const proof = crypto
      .createHmac('sha256', credential)
      .update(`${challenge.payload.nonce}|${device.deviceId}|${challenge.payload.spkiPin}`)
      .digest('hex');
    const authRes = await sendAndWait(ws, {
      type: 'auth.response',
      payload: { deviceId: device.deviceId, nonce: challenge.payload.nonce, proof }
    });
    assert.equal(authRes.type, 'auth.success');

    let closed = false;
    ws.once('close', () => {
      closed = true;
    });

    for (let i = 0; i < SCENE_TILE_COUNT; i += 1) {
      const reply = await sendAndWait(
        ws,
        { type: 'launch', payload: { id: 'vscode', kind: 'app' } },
        (m) => m.type === 'status' || m.type === 'error'
      );
      assert.equal(reply.type, 'status', `launch ${i + 1} should be accepted`);
      await new Promise((resolve) => setTimeout(resolve, SCENE_GAP_MS));
    }

    assert.equal(executed, SCENE_TILE_COUNT);
    assert.equal(closed, false);
    ws.close();
  } finally {
    await server.close();
  }
});
