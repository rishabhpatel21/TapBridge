import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import WebSocket from 'ws';
import { createTapBridgeServer, parseClientMessage } from '../src/index';
import {
  SYSTEM_ACTIONS,
  SystemAction,
  SystemActionResult,
  actionGroup,
  buildCommand,
  isActionEnabled,
  isAppsEnabled,
  listEnabledActions,
  runSystemAction,
  validateSystemActionsConfig
} from '../src/systemActions';
import { ServerConfig, ServerMessage } from '../src/types';

const PLATFORMS: NodeJS.Platform[] = ['linux', 'darwin', 'win32'];

test('defaults: media and volume on, lock and sleep off', () => {
  assert.deepEqual(listEnabledActions(undefined), [
    'media.play_pause',
    'media.next',
    'media.previous',
    'volume.up',
    'volume.down',
    'volume.mute'
  ]);
  assert.equal(isActionEnabled('system.lock', {}), false);
  assert.equal(isActionEnabled('system.sleep', { power: false }), false);
});

test('owner opt-in turns groups on and off independently', () => {
  assert.equal(isActionEnabled('system.sleep', { power: true }), true);
  assert.equal(isActionEnabled('media.next', { media: false }), false);
  assert.equal(isActionEnabled('volume.up', { media: false }), true);
  assert.equal(isActionEnabled('volume.up', { volume: false }), false);
  assert.deepEqual(listEnabledActions({ media: false, volume: false, power: true }), [
    'system.lock',
    'system.sleep'
  ]);
});

test('a non-boolean power value never enables power actions', () => {
  const sneaky = { power: 'true' } as unknown as { power: boolean };
  assert.equal(isActionEnabled('system.lock', sneaky), false);
});

test('actions are grouped as expected', () => {
  assert.equal(actionGroup('media.next'), 'media');
  assert.equal(actionGroup('volume.mute'), 'volume');
  assert.equal(actionGroup('system.sleep'), 'power');
});

test('every action has a fixed command on Linux and Windows, and none carries text from outside', () => {
  for (const platform of ['linux', 'win32'] as const) {
    for (const action of SYSTEM_ACTIONS) {
      const cmd = buildCommand(action, platform);
      assert.ok(cmd, `${action} on ${platform}`);
      assert.equal(typeof cmd.file, 'string');
      assert.ok(cmd.args.every((a) => typeof a === 'string'));
    }
  }
});

test('macOS supports volume, lock and sleep but not media keys yet', () => {
  assert.equal(buildCommand('media.play_pause', 'darwin'), null);
  for (const action of [
    'volume.up',
    'volume.down',
    'volume.mute',
    'system.lock',
    'system.sleep'
  ] as const) {
    assert.ok(buildCommand(action, 'darwin'));
  }
});

test('unsupported platforms return null', () => {
  assert.equal(buildCommand('volume.up', 'freebsd'), null);
  assert.equal(buildCommand('volume.up', 'aix' as NodeJS.Platform), null);
});

test('commands never go through a shell string', () => {
  for (const platform of PLATFORMS) {
    for (const action of SYSTEM_ACTIONS) {
      const cmd = buildCommand(action, platform);
      if (!cmd) continue;
      assert.ok(!/\s/.test(cmd.file), `${cmd.file} must be a bare program name`);
      assert.ok(!['sh', 'bash', 'cmd', 'cmd.exe'].includes(cmd.file));
    }
  }
});

test('Windows key script embeds only the fixed key code', () => {
  const cmd = buildCommand('volume.up', 'win32');
  assert.ok(cmd);
  const encoded = cmd.args[cmd.args.length - 1];
  const script = Buffer.from(encoded, 'base64').toString('utf16le');
  assert.match(script, /keybd_event\(175,0,0/);
});

test('runSystemAction runs the mapped command with a timeout and reports success', async () => {
  const seen: Array<{ file: string; args: readonly string[]; timeout?: number }> = [];
  const fakeExec = ((
    file: string,
    args: string[],
    opts: { timeout?: number },
    cb: (e: Error | null) => void
  ) => {
    seen.push({ file, args, timeout: opts.timeout });
    cb(null);
  }) as unknown as typeof import('child_process').execFile;
  const res = await runSystemAction('volume.mute', { platform: 'linux', execFileFn: fakeExec });
  assert.deepEqual(res, { ok: true, message: 'Done' });
  assert.deepEqual(seen, [
    { file: 'pactl', args: ['set-sink-mute', '@DEFAULT_SINK@', 'toggle'], timeout: 5000 }
  ]);
});

test('runSystemAction hides command errors from the phone', async () => {
  const failing = ((_f: string, _a: string[], _o: unknown, cb: (e: Error | null) => void) =>
    cb(
      new Error('spawn playerctl ENOENT /home/secret/path')
    )) as unknown as typeof import('child_process').execFile;
  const res = await runSystemAction('media.next', { platform: 'linux', execFileFn: failing });
  assert.equal(res.ok, false);
  assert.ok(!JSON.stringify(res).includes('secret'));
  const unsupported = await runSystemAction('media.next', { platform: 'darwin' });
  assert.equal(unsupported.ok === false && unsupported.code, 'unsupported_platform');
});

test('config validation accepts booleans and rejects everything else', () => {
  validateSystemActionsConfig(undefined);
  validateSystemActionsConfig({ media: true, volume: false, power: true });
  assert.throws(() => validateSystemActionsConfig('yes'), /object/);
  assert.throws(() => validateSystemActionsConfig([]), /object/);
  assert.throws(
    () => validateSystemActionsConfig({ power: 'true' }),
    /boolean systemActions.power/
  );
  assert.throws(() => validateSystemActionsConfig({ shell: true }), /Unknown/);
});

test('parseClientMessage accepts only known action names', () => {
  assert.equal(parseClientMessage({ type: 'list_system_actions' }).ok, true);
  for (const action of SYSTEM_ACTIONS) {
    assert.equal(parseClientMessage({ type: 'system_action', payload: { action } }).ok, true);
  }
  for (const bad of ['rm -rf /', 'system.shutdown', '', 5, null, undefined, 'media.next; id']) {
    assert.equal(parseClientMessage({ type: 'system_action', payload: { action: bad } }).ok, false);
  }
  assert.equal(parseClientMessage({ type: 'system_action' }).ok, false);
  assert.equal(parseClientMessage({ type: 'system_action', payload: 'media.next' }).ok, false);
});

// ---- Server integration ----

const config = (systemActions?: ServerConfig['systemActions']): ServerConfig => ({
  port: 0,
  insecureDevTransport: true,
  launchers: [{ id: 'yt', name: 'YouTube', kind: 'website', target: 'https://youtube.com' }],
  systemActions
});

const connect = async (
  systemActions: ServerConfig['systemActions'],
  ran: SystemAction[],
  failWith?: SystemActionResult
) => {
  const server = createTapBridgeServer({
    config: config(systemActions),
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => [],
    runSystemActionFn: async (action) => {
      ran.push(action);
      return failWith ?? { ok: true, message: 'Done' };
    }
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
  assert.equal(challenge.type, 'auth.challenge');
  const send = async (payload: unknown) => {
    ws.send(JSON.stringify(payload));
    return next((m) => m.type !== 'connection.status');
  };
  return { server, ws, next, send, challenge };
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

test('system actions require authentication', async () => {
  const ran: SystemAction[] = [];
  const ctx = await connect(undefined, ran);
  try {
    const res = await ctx.send({ type: 'system_action', payload: { action: 'volume.up' } });
    assert.equal(res.type, 'error');
    if (res.type === 'error') assert.equal(res.payload.code, 'unauthorized');
    assert.deepEqual(ran, []);
  } finally {
    await finish(ctx);
  }
});

test('enabled actions run, disabled actions are refused, and the list reflects config', async () => {
  const ran: SystemAction[] = [];
  const ctx = await connect(undefined, ran);
  try {
    await authenticate(ctx);
    const list = await ctx.send({ type: 'list_system_actions' });
    assert.equal(list.type, 'system_actions');
    if (list.type === 'system_actions') {
      assert.ok(list.payload.actions.includes('media.next'));
      assert.ok(!list.payload.actions.includes('system.lock'));
    }

    const ok = await ctx.send({ type: 'system_action', payload: { action: 'media.next' } });
    assert.equal(ok.type, 'status');
    assert.deepEqual(ran, ['media.next']);

    const blocked = await ctx.send({ type: 'system_action', payload: { action: 'system.lock' } });
    assert.equal(blocked.type, 'error');
    if (blocked.type === 'error') assert.equal(blocked.payload.code, 'action_disabled');
    assert.deepEqual(ran, ['media.next']);

    const invalid = await ctx.send({ type: 'system_action', payload: { action: 'rm -rf /' } });
    assert.equal(invalid.type, 'error');
    assert.deepEqual(ran, ['media.next']);
  } finally {
    await finish(ctx);
  }
});

test('power actions work after opt-in and are rate limited', async () => {
  const ran: SystemAction[] = [];
  const ctx = await connect({ power: true }, ran);
  try {
    await authenticate(ctx);
    const first = await ctx.send({ type: 'system_action', payload: { action: 'system.lock' } });
    assert.equal(first.type, 'status');
    const second = await ctx.send({ type: 'system_action', payload: { action: 'system.sleep' } });
    assert.equal(second.type, 'error');
    if (second.type === 'error') assert.equal(second.payload.code, 'action_cooldown');
    assert.deepEqual(ran, ['system.lock']);
  } finally {
    await finish(ctx);
  }
});

test('a failing action returns an error, not success', async () => {
  const ran: SystemAction[] = [];
  const ctx = await connect(undefined, ran, {
    ok: false,
    code: 'action_failed',
    message: 'The PC could not run that action'
  });
  try {
    await authenticate(ctx);
    const res = await ctx.send({ type: 'system_action', payload: { action: 'volume.down' } });
    assert.equal(res.type, 'error');
    if (res.type === 'error') assert.equal(res.payload.code, 'action_failed');
  } finally {
    await finish(ctx);
  }
});

test('the apps group is off by default, is a config option, and adds no phone action', () => {
  assert.equal(isAppsEnabled(undefined), false);
  assert.equal(isAppsEnabled({}), false);
  assert.equal(isAppsEnabled({ apps: true }), true);
  validateSystemActionsConfig({ apps: true });
  assert.throws(() => validateSystemActionsConfig({ apps: 'yes' }), /boolean systemActions.apps/);
  assert.equal(listEnabledActions({ apps: true }).length, 6);
});
