import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import WebSocket from 'ws';
import { createTapBridgeServer } from '../src/index';
import { createAppWindows } from '../src/appWindows';
import {
  IDENTIFY_BUSY_MESSAGE,
  IDENTIFY_COOLDOWN_MS,
  IDENTIFY_NEEDS_DESKTOP_MESSAGE,
  IDENTIFY_OK_MESSAGE
} from '../src/screens';
import { ServerMessage } from '../src/types';

const NOTEPAD = 'C:\\Windows\\System32\\notepad.exe';

const SCREEN_ROWS = [
  { adapter: 'A1', deviceId: 'MON\\AAA', main: true, x: 0, y: 0, width: 1920, height: 1080 },
  { adapter: 'A2', deviceId: 'MON\\BBB', main: false, x: 1920, y: 0, width: 2560, height: 1440 }
];

type Sent = Record<string, unknown>;

type Options = { canManageApps?: boolean; gate?: Promise<void>; screens?: unknown[] };

const startServer = async (options: Options = {}) => {
  let listRuns = 0;
  const windows = createAppWindows({
    platform: 'win32',
    self: { execPath: 'C:\\node.exe', pid: 1, parentPid: 2 },
    runScript: async () => {
      listRuns += 1;
      if (options.gate) await options.gate;
      return JSON.stringify({
        windows: [
          { exe: NOTEPAD, pid: 11, desc: 'Notepad', iconic: false, front: true, monitor: 1 }
        ],
        screens: options.screens ?? SCREEN_ROWS
      });
    }
  });
  const server = createTapBridgeServer({
    config: { port: 0, insecureDevTransport: true, launchers: [] },
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => [],
    appWindows: windows,
    canManageApps: options.canManageApps,
    processLister: async () => []
  });
  await new Promise<void>((resolve) => {
    if (server.wss.address()) resolve();
    else server.wss.once('listening', () => resolve());
  });
  return { server, runs: () => listRuns };
};

type Server = Awaited<ReturnType<typeof startServer>>['server'];

const connect = async (server: Server, signIn: boolean) => {
  const addr = server.wss.address();
  assert.ok(addr && typeof addr === 'object');
  const ws = new WebSocket(`ws://127.0.0.1:${addr.port}`);
  const queue: ServerMessage[] = [];
  const waiters: Array<() => void> = [];
  ws.on('message', (raw) => {
    queue.push(JSON.parse(raw.toString()) as ServerMessage);
    waiters.splice(0).forEach((wake) => wake());
  });
  const next = async (accept: (m: ServerMessage) => boolean): Promise<ServerMessage> => {
    for (;;) {
      while (queue.length > 0) {
        const m = queue.shift() as ServerMessage;
        if (accept(m)) return m;
      }
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
  };
  await new Promise<void>((resolve) => ws.once('open', () => resolve()));
  const challenge = await next((m) => m.type === 'auth.challenge');
  const send = (payload: unknown) => ws.send(JSON.stringify(payload));
  const ask = async (payload: unknown) => {
    send(payload);
    return next((m) => m.type !== 'connection.status');
  };
  let deviceId = '';
  if (signIn) {
    const { device, credential } = server.registry.createDevice({
      name: 'Phone',
      platform: 'android',
      deviceFingerprint: 'fp'
    });
    deviceId = device.deviceId;
    if (challenge.type !== 'auth.challenge') throw new Error('no challenge');
    const proof = crypto
      .createHmac('sha256', credential)
      .update(`${challenge.payload.nonce}|${device.deviceId}|${challenge.payload.spkiPin}`)
      .digest('hex');
    const res = await ask({
      type: 'auth.response',
      payload: { deviceId: device.deviceId, nonce: challenge.payload.nonce, proof }
    });
    assert.equal(res.type, 'auth.success');
  }
  return { ws, ask, send, next, deviceId, queue };
};

/** Replaces process.send for one test and puts the original back. */
const captureDesktopEvents = (t: { after: (fn: () => void) => void }, present = true) => {
  const original = process.send;
  const sent: Sent[] = [];
  (process as { send?: unknown }).send = present
    ? (message: Sent) => {
        // The server also reports its own state to the desktop app; only identify events count.
        if (message.event === 'screens.identify') sent.push(message);
        return true;
      }
    : undefined;
  t.after(() => {
    (process as { send?: unknown }).send = original;
  });
  return sent;
};

const identifyResult = (m: ServerMessage) => {
  assert.equal(m.type, 'screens.identify.result');
  return m.type === 'screens.identify.result' ? m.payload : { ok: true, message: '' };
};

test('identify tells the desktop app where each screen is and answers ok', async (t) => {
  const sent = captureDesktopEvents(t);
  const { server } = await startServer();
  const phone = await connect(server, true);
  try {
    const result = identifyResult(await phone.ask({ type: 'screens.identify' }));
    assert.deepEqual(result, { ok: true, message: IDENTIFY_OK_MESSAGE });
    assert.deepEqual(sent, [
      {
        type: 'control.event',
        event: 'screens.identify',
        screens: [
          { number: 1, x: 0, y: 0, width: 1920, height: 1080 },
          { number: 2, x: 1920, y: 0, width: 2560, height: 1440 }
        ]
      }
    ]);
    assert.ok(!JSON.stringify(sent).includes('AAA'));
  } finally {
    phone.ws.close();
    await server.close();
  }
});

test('identify is refused before sign-in and reads nothing', async (t) => {
  const sent = captureDesktopEvents(t);
  const { server, runs } = await startServer();
  const phone = await connect(server, false);
  try {
    const res = await phone.ask({ type: 'screens.identify' });
    assert.equal(res.type, 'error');
    if (res.type === 'error') assert.equal(res.payload.code, 'unauthorized');
    assert.equal(sent.length, 0);
    assert.equal(runs(), 0);
  } finally {
    phone.ws.close();
    await server.close();
  }
});

test('identify is refused on a PC that cannot manage apps', async (t) => {
  const sent = captureDesktopEvents(t);
  const { server, runs } = await startServer({ canManageApps: false });
  const phone = await connect(server, true);
  try {
    const res = await phone.ask({ type: 'screens.identify' });
    assert.equal(res.type, 'error');
    if (res.type === 'error') assert.equal(res.payload.code, 'unsupported_platform');
    assert.equal(sent.length, 0);
    assert.equal(runs(), 0);
    const list = await phone.ask({ type: 'list_running' });
    assert.equal(list.type, 'running');
    if (list.type === 'running') assert.equal(list.payload.manage, undefined);
  } finally {
    phone.ws.close();
    await server.close();
  }
});

test('without the desktop app identify answers ok false and reads nothing', async (t) => {
  captureDesktopEvents(t, false);
  const { server, runs } = await startServer();
  const phone = await connect(server, true);
  try {
    const result = identifyResult(await phone.ask({ type: 'screens.identify' }));
    assert.deepEqual(result, { ok: false, message: IDENTIFY_NEEDS_DESKTOP_MESSAGE });
    assert.equal(runs(), 0);
  } finally {
    phone.ws.close();
    await server.close();
  }
});

test('identify is limited to once every 3 seconds for all phones together', async (t) => {
  const sent = captureDesktopEvents(t);
  const clock = { now: Date.now() };
  t.mock.method(Date, 'now', () => clock.now);
  const { server } = await startServer();
  const first = await connect(server, true);
  const second = await connect(server, true);
  try {
    assert.equal(identifyResult(await first.ask({ type: 'screens.identify' })).ok, true);
    clock.now += IDENTIFY_COOLDOWN_MS - 1;
    const blocked = identifyResult(await second.ask({ type: 'screens.identify' }));
    assert.deepEqual(blocked, { ok: false, message: IDENTIFY_BUSY_MESSAGE });
    const again = identifyResult(await first.ask({ type: 'screens.identify' }));
    assert.equal(again.ok, false);
    assert.equal(sent.length, 1);
    clock.now += 2;
    assert.equal(identifyResult(await second.ask({ type: 'screens.identify' })).ok, true);
    assert.equal(sent.length, 2);
  } finally {
    first.ws.close();
    second.ws.close();
    await server.close();
  }
});

test('two identifies at the same moment run one read and one event', async (t) => {
  const sent = captureDesktopEvents(t);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const { server } = await startServer({ gate });
  const first = await connect(server, true);
  const second = await connect(server, true);
  try {
    first.send({ type: 'screens.identify' });
    const blocked = identifyResult(await second.ask({ type: 'screens.identify' }));
    assert.equal(blocked.message, IDENTIFY_BUSY_MESSAGE);
    release();
    const done = identifyResult(await first.next((m) => m.type === 'screens.identify.result'));
    assert.equal(done.ok, true);
    assert.equal(sent.length, 1);
  } finally {
    release();
    first.ws.close();
    second.ws.close();
    await server.close();
  }
});

test('a phone that leaves during the read gets nothing and nothing is shown', async (t) => {
  const sent = captureDesktopEvents(t);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const { server, runs } = await startServer({ gate });
  const phone = await connect(server, true);
  try {
    phone.send({ type: 'screens.identify' });
    while (runs() === 0) await new Promise((resolve) => setTimeout(resolve, 5));
    phone.ws.close();
    await new Promise((resolve) => phone.ws.once('close', resolve));
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(sent.length, 0);
  } finally {
    release();
    await server.close();
  }
});

test('a phone that is revoked during the read gets nothing and nothing is shown', async (t) => {
  const sent = captureDesktopEvents(t);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const { server, runs } = await startServer({ gate });
  const phone = await connect(server, true);
  try {
    phone.send({ type: 'screens.identify' });
    while (runs() === 0) await new Promise((resolve) => setTimeout(resolve, 5));
    server.handleControlRequest({
      requestId: '1',
      action: 'devices.revoke',
      deviceId: phone.deviceId
    });
    release();
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(sent.length, 0);
    assert.ok(!phone.queue.some((m) => m.type === 'screens.identify.result'));
  } finally {
    release();
    phone.ws.close();
    await server.close();
  }
});

test('identify answers ok false when no screen can be read, and shows nothing', async (t) => {
  const sent = captureDesktopEvents(t);
  const { server } = await startServer({ screens: [] });
  const phone = await connect(server, true);
  try {
    const result = identifyResult(await phone.ask({ type: 'screens.identify' }));
    assert.equal(result.ok, false);
    assert.equal(sent.length, 0);
  } finally {
    phone.ws.close();
    await server.close();
  }
});

test('screens.identify takes no payload and extra fields are not used', async (t) => {
  captureDesktopEvents(t);
  const { server } = await startServer();
  const phone = await connect(server, true);
  try {
    const res = await phone.ask({
      type: 'screens.identify',
      payload: { screens: [{ number: 1 }] }
    });
    assert.equal(res.type, 'screens.identify.result');
  } finally {
    phone.ws.close();
    await server.close();
  }
});
