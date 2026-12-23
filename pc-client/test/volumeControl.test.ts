import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import type { execFile } from 'child_process';
import WebSocket from 'ws';
import { createTapBridgeServer, parseClientMessage } from '../src/index';
import {
  VolumeController,
  VolumeResult,
  buildReadVolumeCommands,
  buildSetVolumeCommand,
  cleanPowerShellStderr,
  isValidVolumeLevel,
  parseCsvReading,
  parsePactlReading,
  readVolume,
  setVolume
} from '../src/volumeControl';
import { ServerConfig, ServerMessage } from '../src/types';
import type { MediaControl } from '../src/mediaSessions';

type ExecCall = { file: string; args: string[] };

/** Fake execFile: records calls and answers with canned stdout (or an error). */
const fakeExec = (calls: ExecCall[], respond: (c: ExecCall) => string | Error) =>
  ((file: string, args: string[], _opts: unknown, cb: (e: Error | null, out: string) => void) => {
    const call = { file, args };
    calls.push(call);
    const result = respond(call);
    setImmediate(() => (result instanceof Error ? cb(result, '') : cb(null, result)));
  }) as unknown as typeof execFile;

test('only integers from 0 to 100 are valid volume levels', () => {
  for (const ok of [0, 1, 50, 99, 100]) assert.equal(isValidVolumeLevel(ok), true, String(ok));
  for (const bad of [-1, 101, 50.5, Number.NaN, Infinity, '50', null, undefined, {}, [50]]) {
    assert.equal(isValidVolumeLevel(bad), false, String(bad));
  }
});

test('set commands embed only the validated integer', () => {
  assert.deepEqual(buildSetVolumeCommand(42, 'linux'), {
    file: 'pactl',
    args: ['set-sink-volume', '@DEFAULT_SINK@', '42%']
  });
  assert.deepEqual(buildSetVolumeCommand(7, 'darwin'), {
    file: 'osascript',
    args: ['-e', 'set volume output volume 7']
  });
  const win = buildSetVolumeCommand(30, 'win32');
  assert.equal(win?.file, 'powershell.exe');
  const script = Buffer.from(win?.args[win.args.length - 1] ?? '', 'base64').toString('utf16le');
  assert.match(script, /\[TapBridgeAudio\]::SetVolume\(30 \/ 100\)/);
  assert.match(script, /\$ErrorActionPreference = .Stop./);
});

test('set commands refuse invalid levels and unknown platforms', () => {
  assert.equal(buildSetVolumeCommand(101, 'linux'), null);
  assert.equal(buildSetVolumeCommand(-5, 'darwin'), null);
  assert.equal(buildSetVolumeCommand(Number('1; rm -rf /'), 'win32'), null);
  assert.equal(buildSetVolumeCommand(50, 'freebsd'), null);
  assert.equal(buildReadVolumeCommands('aix'), null);
});

test('readers parse pactl, osascript and PowerShell output', () => {
  assert.deepEqual(
    parsePactlReading(
      'Volume: front-left: 39321 /  60% / -13.30 dB,   front-right: 39321 /  60% / -13.30 dB',
      'Mute: no'
    ),
    { level: 60, muted: false }
  );
  assert.deepEqual(parsePactlReading('', 'Mute: yes'), { level: null, muted: true });
  assert.deepEqual(parseCsvReading('35,false\n'), { level: 35, muted: false });
  assert.deepEqual(parseCsvReading('100,True'), { level: 100, muted: true });
  assert.deepEqual(parseCsvReading('missing value,false'), { level: null, muted: false });
  assert.deepEqual(parseCsvReading('250,false'), { level: 100, muted: false });
  assert.deepEqual(parseCsvReading('garbage'), { level: null, muted: null });
});

test('setVolume runs the set command and then reads the level back', async () => {
  const calls: ExecCall[] = [];
  const execFileFn = fakeExec(calls, (c) =>
    c.args[0] === 'get-sink-volume'
      ? 'Volume: front-left: 1 / 55% / 0 dB'
      : c.args[0] === 'get-sink-mute'
        ? 'Mute: no'
        : ''
  );
  const result = await setVolume(55, { platform: 'linux', execFileFn });
  assert.deepEqual(result, { ok: true, reading: { level: 55, muted: false } });
  assert.equal(calls[0].args[0], 'set-sink-volume');
  assert.equal(calls.length, 3);
});

test('on Windows one command sets the level and reports it back', async () => {
  const calls: ExecCall[] = [];
  const execFileFn = fakeExec(calls, () => '55,False\r\n');
  const result = await setVolume(55, { platform: 'win32', execFileFn });
  assert.deepEqual(result, { ok: true, reading: { level: 55, muted: false } });
  assert.equal(calls.length, 1);
});

test('CLIXML stderr is reduced to the readable error text', () => {
  const clixml =
    '#< CLIXML\r\n<Objs Version="1.1.0.1" xmlns="http://schemas.microsoft.com/powershell/2004/04">' +
    '<Obj S="progress" RefId="0"><MS><AV>Preparing modules for first use.</AV></MS></Obj>' +
    '<S S="Error">Exception setting "Volume": &quot;boom&quot;_x000D__x000A_</S></Objs>';
  assert.equal(cleanPowerShellStderr(clixml), 'Exception setting "Volume": "boom"');
  assert.equal(cleanPowerShellStderr('  plain text \n'), 'plain text');
});

test('the Windows set script falls back to media keys and silences progress output', () => {
  const win = buildSetVolumeCommand(30, 'win32');
  const script = Buffer.from(win?.args[win.args.length - 1] ?? '', 'base64').toString('utf16le');
  assert.match(script, /\$ProgressPreference = 'SilentlyContinue'/);
  assert.match(script, /catch \{/);
  assert.match(script, /keybd_event\(174/);
  assert.match(script, /\$i -lt 15;/);
});

test('notes from a successful command are passed to onNote', async () => {
  const notes: string[] = [];
  const execFileFn = ((
    _f: string,
    _a: string[],
    _o: unknown,
    cb: (e: null, o: string, s: string) => void
  ) =>
    setImmediate(() =>
      cb(null, '30,', 'Windows audio API failed: no device')
    )) as unknown as typeof execFile;
  const result = await setVolume(30, {
    platform: 'win32',
    execFileFn,
    onNote: (n) => notes.push(n)
  });
  assert.deepEqual(result, { ok: true, reading: { level: 30, muted: null } });
  assert.deepEqual(notes, ['Windows audio API failed: no device']);
});

const decodeScript = (call: ExecCall): string =>
  Buffer.from(call.args[call.args.length - 1], 'base64').toString('utf16le');

test('once the audio API has failed, Windows sets press only the difference in keys', async () => {
  const calls: ExecCall[] = [];
  // Empty mute state is how the script reports that it used the key fallback.
  const execFileFn = fakeExec(calls, (c) => `${/\$i -lt 15;/.test(decodeScript(c)) ? 30 : 50},`);
  const controller = new VolumeController({ platform: 'win32', execFileFn });
  const first = await controller.set(50);
  assert.deepEqual(first, { ok: true, reading: { level: 50, muted: null } });
  assert.match(decodeScript(calls[0]), /\$i -lt 50;/); // first set: unknown start, full reset
  await controller.set(30);
  const second = decodeScript(calls[1]);
  assert.doesNotMatch(second, /TapBridgeAudio/); // no audio API attempt any more
  assert.match(second, /keybd_event\(174/); // 10 steps down from 50% to 30%
  assert.match(second, /\$i -lt 10;/);
  assert.doesNotMatch(second, /keybd_event\(175/);
});

test('Windows volume reads fall back to the last known level instead of an error', async () => {
  const execFileFn = fakeExec([], () => new Error('boom'));
  const controller = new VolumeController({ platform: 'win32', execFileFn });
  assert.deepEqual(await controller.get(), { ok: true, reading: { level: null, muted: null } });
});

test('a failing command reports action_failed and never throws', async () => {
  const execFileFn = fakeExec([], () => new Error('boom'));
  const set = await setVolume(10, { platform: 'linux', execFileFn });
  const read = await readVolume({ platform: 'linux', execFileFn });
  for (const result of [set, read]) {
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, 'action_failed');
  }
});

test('unsupported platforms return unsupported_platform', async () => {
  const result = await readVolume({ platform: 'aix' });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'unsupported_platform');
});

test('the controller collapses a burst of changes into one running and one pending', async () => {
  const calls: ExecCall[] = [];
  const execFileFn = fakeExec(calls, (c) =>
    c.args[0] === 'get-sink-volume'
      ? 'Volume: 1 / 20% / 0 dB'
      : c.args[0] === 'get-sink-mute'
        ? 'Mute: no'
        : ''
  );
  const controller = new VolumeController({ platform: 'linux', execFileFn });
  const results = await Promise.all([10, 20, 30, 40, 50].map((level) => controller.set(level)));
  const setCalls = calls.filter((c) => c.args[0] === 'set-sink-volume').map((c) => c.args[2]);
  assert.deepEqual(setCalls, ['10%', '50%']);
  assert.equal(results.length, 5);
  assert.ok(results.every((r) => r.ok));
});

// ---- protocol ----

test('volume messages are validated before dispatch', () => {
  assert.equal(parseClientMessage({ type: 'volume.get' }).ok, true);
  const ok = parseClientMessage({ type: 'volume.set', payload: { level: 64 } });
  assert.equal(ok.ok, true);
  for (const payload of [
    undefined,
    'high',
    {},
    { level: '64' },
    { level: 64.5 },
    { level: 101 },
    { level: -1 }
  ]) {
    assert.equal(
      parseClientMessage({ type: 'volume.set', payload }).ok,
      false,
      JSON.stringify(payload)
    );
  }
});

// ---- server integration ----

type Fake = {
  get(): Promise<VolumeResult>;
  set(level: number): Promise<VolumeResult>;
};

const connect = async (
  systemActions: ServerConfig['systemActions'],
  fake: Fake,
  media?: MediaControl
) => {
  const server = createTapBridgeServer({
    config: { port: 0, insecureDevTransport: true, launchers: [], systemActions },
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => [],
    volumeControl: fake,
    mediaControl: media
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
  return { server, ws, send, challenge };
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

const okFake = (calls: string[]): Fake => ({
  get: async () => {
    calls.push('get');
    return { ok: true, reading: { level: 42, muted: false } };
  },
  set: async (level) => {
    calls.push(`set:${level}`);
    return { ok: true, reading: { level, muted: false } };
  }
});

test('volume messages need authentication', async () => {
  const calls: string[] = [];
  const ctx = await connect(undefined, okFake(calls));
  try {
    const res = await ctx.send({ type: 'volume.set', payload: { level: 30 } });
    assert.equal(res.type, 'error');
    if (res.type === 'error') assert.equal(res.payload.code, 'unauthorized');
    assert.deepEqual(calls, []);
  } finally {
    await finish(ctx);
  }
});

test('an authenticated phone can read and set the volume', async () => {
  const calls: string[] = [];
  const ctx = await connect(undefined, okFake(calls));
  try {
    await authenticate(ctx);
    const got = await ctx.send({ type: 'volume.get' });
    assert.equal(got.type, 'volume.level');
    if (got.type === 'volume.level') assert.deepEqual(got.payload, { level: 42, muted: false });
    const set = await ctx.send({ type: 'volume.set', payload: { level: 80 } });
    assert.equal(set.type, 'volume.level');
    if (set.type === 'volume.level') assert.equal(set.payload.level, 80);
    const bad = await ctx.send({ type: 'volume.set', payload: { level: 500 } });
    assert.equal(bad.type, 'error');
    assert.deepEqual(calls, ['get', 'set:80']);
  } finally {
    await finish(ctx);
  }
});

test('volume is refused when the owner turned the volume group off', async () => {
  const calls: string[] = [];
  const ctx = await connect({ volume: false }, okFake(calls));
  try {
    await authenticate(ctx);
    for (const msg of [{ type: 'volume.get' }, { type: 'volume.set', payload: { level: 10 } }]) {
      const res = await ctx.send(msg);
      assert.equal(res.type, 'error');
      if (res.type === 'error') assert.equal(res.payload.code, 'action_disabled');
    }
    assert.deepEqual(calls, []);
  } finally {
    await finish(ctx);
  }
});

test('a PC that cannot change volume answers with an error, not a level', async () => {
  const fake: Fake = {
    get: async () => ({ ok: false, code: 'unsupported_platform', message: 'Not supported' }),
    set: async () => ({ ok: false, code: 'action_failed', message: 'Failed' })
  };
  const ctx = await connect(undefined, fake);
  try {
    await authenticate(ctx);
    const res = await ctx.send({ type: 'volume.set', payload: { level: 20 } });
    assert.equal(res.type, 'error');
    if (res.type === 'error') assert.equal(res.payload.code, 'action_failed');
  } finally {
    await finish(ctx);
  }
});

test('a failing volume command reports why it failed', async () => {
  const failures: unknown[] = [];
  const timeout = Object.assign(new Error('Command failed'), { killed: true, code: null });
  const exec = fakeExec([], () => timeout);
  const result = await setVolume(40, {
    platform: 'win32',
    execFileFn: exec,
    onFailure: (f) => failures.push(f)
  });
  assert.equal(result.ok, false);
  assert.equal(failures.length, 1);
  assert.deepEqual(failures[0], {
    operation: 'set',
    file: 'powershell.exe',
    timedOut: true,
    exitCode: null,
    detail: 'Command failed'
  });
});

test('a failing volume read reports the failure too', async () => {
  const failures: Array<{ operation: string }> = [];
  const exec = fakeExec([], () => new Error('boom'));
  const result = await readVolume({
    platform: 'linux',
    execFileFn: exec,
    onFailure: (f) => failures.push(f)
  });
  assert.equal(result.ok, false);
  assert.equal(failures[0]?.operation, 'get');
});

const fakeMedia = (calls: string[]): MediaControl => ({
  list: async () => {
    calls.push('list');
    return {
      ok: true,
      value: [
        { id: 'Spotify.exe', app: 'Spotify', title: 'Song', artist: 'Band', state: 'playing' }
      ]
    };
  },
  control: async (playerId, command) => {
    calls.push(`control:${playerId}:${command}`);
    return playerId === 'Spotify.exe'
      ? { ok: true, value: null }
      : { ok: false, code: 'player_not_found', message: 'That player is no longer running' };
  }
});

test('media messages need authentication', async () => {
  const calls: string[] = [];
  const ctx = await connect(undefined, okFake([]), fakeMedia(calls));
  try {
    const res = await ctx.send({ type: 'media.list' });
    assert.equal(res.type, 'error');
    if (res.type === 'error') assert.equal(res.payload.code, 'unauthorized');
    assert.deepEqual(calls, []);
  } finally {
    await finish(ctx);
  }
});

test('an authenticated phone can list and control players', async () => {
  const calls: string[] = [];
  const ctx = await connect(undefined, okFake([]), fakeMedia(calls));
  try {
    await authenticate(ctx);
    const listed = await ctx.send({ type: 'media.list' });
    assert.equal(listed.type, 'media.players');
    if (listed.type === 'media.players') assert.equal(listed.payload.players[0].app, 'Spotify');
    const controlled = await ctx.send({
      type: 'media.control',
      payload: { playerId: 'Spotify.exe', command: 'pause' }
    });
    assert.equal(controlled.type, 'media.players');
    const missing = await ctx.send({
      type: 'media.control',
      payload: { playerId: 'ghost', command: 'next' }
    });
    assert.equal(missing.type, 'error');
    if (missing.type === 'error') assert.equal(missing.payload.code, 'player_not_found');
    const invalid = await ctx.send({
      type: 'media.control',
      payload: { playerId: 'Spotify.exe', command: 'format' }
    });
    assert.equal(invalid.type, 'error');
    assert.deepEqual(calls, ['list', 'control:Spotify.exe:pause', 'list', 'control:ghost:next']);
  } finally {
    await finish(ctx);
  }
});

test('media control is refused when the owner turned the media group off', async () => {
  const calls: string[] = [];
  const ctx = await connect({ media: false }, okFake([]), fakeMedia(calls));
  try {
    await authenticate(ctx);
    const res = await ctx.send({ type: 'media.list' });
    assert.equal(res.type, 'error');
    if (res.type === 'error') assert.equal(res.payload.code, 'action_disabled');
    assert.deepEqual(calls, []);
  } finally {
    await finish(ctx);
  }
});

test('control channel media and volume actions validate input and skip the phone switches', async () => {
  const calls: string[] = [];
  const media: MediaControl = {
    list: async () => ({
      ok: true,
      value: [{ id: 'a', app: 'Spotify', title: 'T', artist: 'A', state: 'playing' }]
    }),
    control: async (id, command) => {
      calls.push(`${id}:${command}`);
      return { ok: true, value: null };
    }
  };
  const volume: Fake = {
    get: async () => ({ ok: true, reading: { level: 30, muted: false } }),
    set: async (level) => {
      calls.push(`volume:${level}`);
      return { ok: true, reading: { level, muted: false } };
    }
  };
  const server = createTapBridgeServer({
    // Phone-facing groups are off, the owner's tray must still work.
    config: {
      port: 0,
      insecureDevTransport: true,
      launchers: [],
      systemActions: { media: false, volume: false, power: false }
    },
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => [],
    volumeControl: volume,
    mediaControl: media
  });
  try {
    const listed = await server.handleControlRequestAsync({ requestId: '1', action: 'media.list' });
    assert.equal(listed.ok, true);
    const done = await server.handleControlRequestAsync({
      requestId: '2',
      action: 'media.control',
      playerId: 'a',
      command: 'next'
    });
    assert.equal(done.ok, true);
    assert.deepEqual(calls, ['a:next']);

    for (const bad of [
      { playerId: 'a'.repeat(5000), command: 'next' },
      { playerId: 'a', command: 'explode' },
      { playerId: '', command: 'next' }
    ]) {
      const res = await server.handleControlRequestAsync({
        requestId: '3',
        action: 'media.control',
        ...bad
      } as never);
      assert.equal(res.ok, false);
    }
    assert.deepEqual(calls, ['a:next']);

    const set = await server.handleControlRequestAsync({
      requestId: '4',
      action: 'volume.set',
      level: 40
    });
    assert.deepEqual(set.data, { level: 40, muted: false });
    for (const level of [101, -1, 1.5, '5']) {
      const res = await server.handleControlRequestAsync({
        requestId: '5',
        action: 'volume.set',
        level
      } as never);
      assert.equal(res.ok, false, String(level));
    }
    assert.deepEqual(calls, ['a:next', 'volume:40']);
    const read = await server.handleControlRequestAsync({ requestId: '6', action: 'volume.get' });
    assert.deepEqual(read.data, { level: 30, muted: false });
    const state = await server.handleControlRequestAsync({ requestId: '7', action: 'state.get' });
    assert.equal(state.ok, true);
  } finally {
    await server.close();
  }
});

test('the Windows scripts use the real MMDeviceEnumerator class id and a pointer context', () => {
  const read = buildReadVolumeCommands('win32');
  const set = buildSetVolumeCommand(30, 'win32');
  assert.ok(read && set);
  for (const command of [read[0], set]) {
    const script = Buffer.from(command.args[command.args.length - 1], 'base64').toString('utf16le');
    assert.match(script, /ComImport, Guid\("BCDE0395-E52F-467C-8E3D-C4579291692E"\)/);
    assert.doesNotMatch(script, /BCDE0395-E52F-46C0/);
    assert.match(script, /SetMasterVolumeLevelScalar\(float fLevel, IntPtr pguidEventContext\)/);
    assert.match(
      script,
      /SetMute\(\[MarshalAs\(UnmanagedType.Bool\)\] bool bMute, IntPtr pguidEventContext\)/
    );
    assert.doesNotMatch(script, /Guid\.Empty/);
  }
});
