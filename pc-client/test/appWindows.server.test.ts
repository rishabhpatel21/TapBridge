import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import WebSocket from 'ws';
import { createTapBridgeServer } from '../src/index';
import { createAppWindows, type ScriptRequest } from '../src/appWindows';
import type { ProcessLister } from '../src/runningApps';
import { ServerConfig, ServerMessage } from '../src/types';

const NOTEPAD = 'C:\\Windows\\System32\\notepad.exe';

const SCREEN_ROWS = [
  {
    adapter: '\\\\.\\DISPLAY1',
    deviceId: 'MONITOR\\AAA\\{1}',
    main: true,
    x: 0,
    y: 0,
    width: 1920,
    height: 1080
  }
];

const makeFakeWindows = (closing: { on: boolean }) => {
  const calls: ScriptRequest[] = [];
  let rows = [{ exe: NOTEPAD, pid: 11, desc: 'Notepad', iconic: false, front: true, monitor: 0 }];
  const windows = createAppWindows({
    platform: 'win32',
    isClosingEnabled: () => closing.on,
    now: () => Date.now(),
    self: { execPath: 'C:\\node.exe', pid: 1, parentPid: 2 },
    runScript: async (request) => {
      calls.push(request);
      if (request.mode === 'list') return JSON.stringify({ windows: rows, screens: SCREEN_ROWS });
      if (request.mode !== 'focus') rows = [];
      return JSON.stringify({ status: 'ok' });
    }
  });
  return { windows, calls };
};

const connect = async (
  systemActions: ServerConfig['systemActions'],
  processLister: ProcessLister = async () => []
) => {
  const closing = { on: systemActions?.apps === true };
  const fake = makeFakeWindows(closing);
  const server = createTapBridgeServer({
    config: { port: 0, insecureDevTransport: true, launchers: [], systemActions },
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => [],
    processLister,
    appWindows: fake.windows
  });
  await new Promise<void>((resolve) => {
    if (server.wss.address()) resolve();
    else server.wss.once('listening', () => resolve());
  });
  const addr = server.wss.address();
  assert.ok(addr && typeof addr === 'object');
  const ws = new WebSocket(`ws://127.0.0.1:${addr.port}`);
  const queue: ServerMessage[] = [];
  const waiters: Array<(m: ServerMessage) => void> = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString()) as ServerMessage;
    const w = waiters.shift();
    if (w) w(msg);
    else queue.push(msg);
  });
  const next = (accept: (m: ServerMessage) => boolean = () => true) =>
    new Promise<ServerMessage>((resolve) => {
      const take = () => {
        while (queue.length > 0) {
          const m = queue.shift() as ServerMessage;
          if (accept(m)) return resolve(m);
        }
        waiters.push((m) => (accept(m) ? resolve(m) : take()));
      };
      take();
    });
  await new Promise<void>((resolve) => ws.once('open', () => resolve()));
  const challenge = await next((m) => m.type === 'auth.challenge');
  const send = async (payload: unknown) => {
    ws.send(JSON.stringify(payload));
    return next((m) => m.type !== 'connection.status');
  };
  return { server, ws, send, challenge, calls: fake.calls, closing };
};

const authenticate = async (ctx: Awaited<ReturnType<typeof connect>>) => {
  const { device, credential } = ctx.server.registry.createDevice({
    name: 'Phone',
    platform: 'android',
    deviceFingerprint: 'fp'
  });
  if (ctx.challenge.type !== 'auth.challenge') throw new Error('no challenge');
  const proof = crypto
    .createHmac('sha256', credential)
    .update(`${ctx.challenge.payload.nonce}|${device.deviceId}|${ctx.challenge.payload.spkiPin}`)
    .digest('hex');
  const res = await ctx.send({
    type: 'auth.response',
    payload: { deviceId: device.deviceId, nonce: ctx.challenge.payload.nonce, proof }
  });
  assert.equal(res.type, 'auth.success');
};

const finish = async (ctx: Awaited<ReturnType<typeof connect>>) => {
  ctx.ws.close();
  await ctx.server.close();
};

test('running messages need authentication and run nothing before it', async () => {
  const ctx = await connect(undefined);
  try {
    const res = await ctx.send({ type: 'running.list' });
    assert.equal(res.type, 'error');
    if (res.type === 'error') assert.equal(res.payload.code, 'unauthorized');
    assert.equal(ctx.calls.length, 0);
  } finally {
    await finish(ctx);
  }
});

test('list_running tells the phone whether it can manage apps and whether closing is on', async () => {
  for (const apps of [false, true]) {
    const ctx = await connect({ apps });
    try {
      await authenticate(ctx);
      const res = await ctx.send({ type: 'list_running' });
      assert.equal(res.type, 'running');
      if (res.type === 'running')
        assert.deepEqual(res.payload.manage, { close: apps, screens: true, move: false });
    } finally {
      await finish(ctx);
    }
  }
});

test('list_running still carries manage when the process scan fails', async () => {
  const ctx = await connect({ apps: true }, async () => {
    throw new Error('tasklist timed out');
  });
  try {
    await authenticate(ctx);
    const res = await ctx.send({ type: 'list_running' });
    assert.equal(res.type, 'running');
    if (res.type === 'running') {
      assert.deepEqual(res.payload.ids, []);
      assert.deepEqual(res.payload.manage, { close: true, screens: true, move: false });
    }
  } finally {
    await finish(ctx);
  }
});

test('a failed process scan sends nothing to a phone that has gone', async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const ctx = await connect({ apps: true }, async () => {
    await gate;
    throw new Error('tasklist timed out');
  });
  try {
    await authenticate(ctx);
    ctx.ws.send(JSON.stringify({ type: 'list_running' }));
    ctx.ws.close();
    await new Promise((resolve) => setTimeout(resolve, 30));
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(ctx.server.wss.clients.size, 0);
  } finally {
    await finish(ctx);
  }
});

test('running.list returns apps with no titles, paths or pids', async () => {
  const ctx = await connect(undefined);
  try {
    await authenticate(ctx);
    const res = await ctx.send({ type: 'running.list' });
    assert.equal(res.type, 'running.apps');
    if (res.type !== 'running.apps') return;
    assert.equal(res.payload.close, false);
    assert.equal(res.payload.apps.length, 1);
    assert.deepEqual(Object.keys(res.payload.apps[0]).sort(), [
      'id',
      'name',
      'screenIds',
      'state',
      'windows'
    ]);
    assert.deepEqual(res.payload.screens?.length, 1);
    assert.equal(res.payload.screens?.[0].number, 1);
    assert.equal(res.payload.apps[0].screenIds?.[0], res.payload.screens?.[0].id);
    assert.ok(!JSON.stringify(res).includes('System32'));
  } finally {
    await finish(ctx);
  }
});

test('focus works with closing off, close and force close are refused and run nothing', async () => {
  const ctx = await connect(undefined);
  try {
    await authenticate(ctx);
    const listed = await ctx.send({ type: 'running.list' });
    if (listed.type !== 'running.apps') throw new Error('no list');
    const id = listed.payload.apps[0].id;
    const focus = await ctx.send({ type: 'running.action', payload: { action: 'focus', id } });
    assert.equal(focus.type, 'running.result');
    if (focus.type === 'running.result') assert.equal(focus.payload.ok, true);
    const before = ctx.calls.length;
    for (const action of ['close', 'force_close']) {
      const res = await ctx.send({ type: 'running.action', payload: { action, id } });
      assert.equal(res.type, 'running.result');
      if (res.type === 'running.result') {
        assert.equal(res.payload.ok, false);
        assert.equal(res.payload.code, 'closing_off');
        assert.equal(res.payload.id, id);
      }
    }
    assert.equal(ctx.calls.length, before);
  } finally {
    await finish(ctx);
  }
});

test('with Close apps on, a close works and is written to the activity log without paths', async () => {
  const ctx = await connect({ apps: true });
  try {
    await authenticate(ctx);
    const listed = await ctx.send({ type: 'running.list' });
    if (listed.type !== 'running.apps') throw new Error('no list');
    const res = await ctx.send({
      type: 'running.action',
      payload: { action: 'close', id: listed.payload.apps[0].id }
    });
    assert.equal(res.type, 'running.result');
    if (res.type === 'running.result') assert.equal(res.payload.ok, true);
    const state = ctx.server.handleControlRequest({ requestId: '1', action: 'state.get' });
    const activity = (state.data as { activity: { message: string }[] }).activity;
    assert.ok(activity.some((entry) => /^Closed Notepad: done$/.test(entry.message)));
    assert.ok(!JSON.stringify(activity).includes('System32'));
  } finally {
    await finish(ctx);
  }
});

test('a bad running.action counts as an invalid message and runs nothing', async () => {
  const ctx = await connect({ apps: true });
  try {
    await authenticate(ctx);
    const res = await ctx.send({ type: 'running.action', payload: { action: 'kill', id: 'x' } });
    assert.equal(res.type, 'error');
    assert.equal(ctx.calls.length, 0);
  } finally {
    await finish(ctx);
  }
});
