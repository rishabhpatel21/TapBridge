import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import WebSocket from 'ws';
import { createTapBridgeServer } from '../src/index';
import {
  createWindowPlacement,
  type MoveCommand,
  type PlacementHelper
} from '../src/windowPlacement';
import { buildScreens } from '../src/screens';
import { ServerConfig, ServerMessage } from '../src/types';

const RAW_SCREENS = [
  {
    adapter: '\\\\.\\DISPLAY1',
    deviceId: 'MON\\AAA',
    main: true,
    x: 0,
    y: 0,
    width: 1920,
    height: 1080
  }
];
const SCREEN_ID = buildScreens(RAW_SCREENS).screens[0].id;
const EXE = 'C:\\Apps\\foo.exe';

const connect = async (systemActions: ServerConfig['systemActions']) => {
  const counters = { helpers: 0, moves: [] as MoveCommand[], launches: 0 };
  let lists = 0;
  const helper: PlacementHelper = {
    ready: async () => undefined,
    list: async () => {
      lists += 1;
      const windows =
        lists === 1 ? [] : [{ n: 7, exe: EXE, started: 0, iconic: false, front: true, monitor: 0 }];
      return { windows, screens: RAW_SCREENS };
    },
    move: async (command) => {
      if (!command.dry) counters.moves.push(command);
      return { status: 'ok', aligned: true };
    },
    close: () => undefined
  };
  const windowPlacement = createWindowPlacement({
    platform: 'win32',
    createHelper: () => {
      counters.helpers += 1;
      return helper;
    },
    isMovingEnabled: () => systemActions?.windows === true,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, Math.min(ms, 5))),
    idleMs: 10
  });
  const server = createTapBridgeServer({
    config: {
      port: 0,
      insecureDevTransport: true,
      launchers: [{ id: 'foo', name: 'Foo', kind: 'app', target: EXE }],
      systemActions
    },
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => [],
    executeLauncherFn: async () => {
      counters.launches += 1;
      return { status: 'accepted', message: 'Launch accepted' };
    },
    windowPlacement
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
  const { device, credential } = server.registry.createDevice({
    name: 'Phone',
    platform: 'android',
    deviceFingerprint: 'fp'
  });
  if (challenge.type !== 'auth.challenge') throw new Error('no challenge');
  const proof = crypto
    .createHmac('sha256', credential)
    .update(`${challenge.payload.nonce}|${device.deviceId}|${challenge.payload.spkiPin}`)
    .digest('hex');
  ws.send(
    JSON.stringify({
      type: 'auth.response',
      payload: { deviceId: device.deviceId, nonce: challenge.payload.nonce, proof }
    })
  );
  await next((m) => m.type === 'auth.success');
  const send = (payload: unknown) => ws.send(JSON.stringify(payload));
  const finish = async () => {
    ws.close();
    await server.close();
  };
  return { send, next, counters, finish };
};

const LAUNCH = { type: 'launch', payload: { id: 'foo', kind: 'app' } };

test('a launch without place starts no helper and sends no place.result', async () => {
  const ctx = await connect({ windows: true });
  try {
    ctx.send(LAUNCH);
    const status = await ctx.next((m) => m.type === 'status');
    assert.equal(status.type, 'status');
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(ctx.counters.helpers, 0);
    assert.equal(ctx.counters.launches, 1);
  } finally {
    await ctx.finish();
  }
});

test('with the switch on, status comes first and place.result follows with the launch id', async () => {
  const ctx = await connect({ windows: true });
  try {
    ctx.send({
      type: 'launch',
      payload: { id: 'foo', kind: 'app', place: { screenId: SCREEN_ID, layout: 'right' } }
    });
    const seen: string[] = [];
    const status = await ctx.next((m) => {
      seen.push(m.type);
      return m.type === 'status';
    });
    assert.equal(status.type === 'status' && status.payload.ok, true);
    const placed = await ctx.next((m) => m.type === 'place.result');
    assert.deepEqual(placed.type === 'place.result' && placed.payload, {
      id: 'foo',
      ok: true,
      message: 'Moved.'
    });
    assert.equal(ctx.counters.moves.length, 1);
    assert.equal(ctx.counters.moves[0].layout, 'right');
  } finally {
    await ctx.finish();
  }
});

test('with the switch off the app opens and the phone is told moving_off', async () => {
  const ctx = await connect({ windows: false });
  try {
    ctx.send({
      type: 'launch',
      payload: { id: 'foo', kind: 'app', place: { screenId: SCREEN_ID, layout: 'left' } }
    });
    await ctx.next((m) => m.type === 'status');
    const placed = await ctx.next((m) => m.type === 'place.result');
    assert.equal(placed.type === 'place.result' && placed.payload.code, 'moving_off');
    assert.equal(ctx.counters.launches, 1);
    assert.equal(ctx.counters.helpers, 0);
  } finally {
    await ctx.finish();
  }
});

test('a broken place is rejected before anything launches', async () => {
  const ctx = await connect({ windows: true });
  try {
    ctx.send({
      type: 'launch',
      payload: { id: 'foo', kind: 'app', place: { screenId: 'main', layout: 'left' } }
    });
    const error = await ctx.next((m) => m.type === 'error');
    assert.equal(error.type === 'error' && error.payload.code, 'invalid_schema');
    assert.equal(ctx.counters.launches, 0);
  } finally {
    await ctx.finish();
  }
});
