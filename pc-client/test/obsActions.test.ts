import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import WebSocket from 'ws';
import { createTapBridgeServer, parseClientMessage } from '../src/index';
import {
  OBS_ACTIONS,
  OBS_PASSWORD_KEY,
  OBS_STREAM_COOLDOWN_MS,
  ObsClientLike,
  createObsController
} from '../src/obsActions';
import { ObsAuthError } from '../src/obsClient';
import {
  OWNER_SETTINGS_FILE_NAME,
  loadOwnerSettings,
  parseOwnerSettings,
  saveOwnerSettings
} from '../src/ownerSettings';
import type { ServerConfig, ServerMessage } from '../src/types';
import { DOC_PASSWORD, startFakeObs } from './helpers/fakeObs';

const SECRET = 'my-obs-password';

/** Answers like OBS: a mic, a non-audio source that has no mute state, and two scenes. */
const obsReply = (type: string, data?: unknown): unknown => {
  switch (type) {
    case 'GetStreamStatus':
      return { outputActive: true };
    case 'GetRecordStatus':
      return { outputActive: false };
    case 'GetSceneList':
      return {
        currentProgramSceneName: 'Game',
        scenes: [{ sceneName: 'Break' }, { sceneName: 'Game' }]
      };
    case 'GetInputList':
      return { inputs: [{ inputName: 'Mic' }, { inputName: 'Overlay' }] };
    case 'GetInputMute':
      if ((data as { inputName: string }).inputName === 'Overlay') {
        throw new Error('The specified input does not support audio.');
      }
      return { inputMuted: true };
    default:
      return {};
  }
};

const setup = (
  opts: {
    enabled?: boolean;
    connectError?: () => Error | null;
    reply?: (type: string, data?: unknown) => unknown;
  } = {}
) => {
  const sent: Array<{ type: string; data?: unknown }> = [];
  const failures: string[] = [];
  const clock = { now: 1_000_000 };
  const settings = { enabled: opts.enabled ?? true, port: 4455 };
  const clients: Array<{ connected: boolean }> = [];
  const controller = createObsController({
    getSettings: () => settings,
    getPassword: () => SECRET,
    now: () => clock.now,
    onFailure: (failure) => failures.push(JSON.stringify(failure)),
    createClient: (): ObsClientLike => {
      const client = {
        connected: false,
        connect: async () => {
          const error = opts.connectError?.() ?? null;
          if (error) throw error;
          client.connected = true;
        },
        request: async (type: string, data?: object) => {
          sent.push({ type, data });
          return (opts.reply ?? obsReply)(type, data) as never;
        },
        close: () => {
          client.connected = false;
        }
      };
      clients.push(client);
      return client;
    }
  });
  const actionsSent = () => sent.filter((entry) => !entry.type.startsWith('Get'));
  return { controller, sent, actionsSent, failures, clock, settings, clients };
};

test('state lists scenes and only the inputs that have a mute state', async () => {
  const { controller } = setup();
  assert.deepEqual(await controller.state(), {
    available: true,
    streaming: true,
    recording: false,
    currentScene: 'Game',
    scenes: ['Break', 'Game'],
    inputs: [{ name: 'Mic', muted: true }]
  });
});

test('each action sends exactly one matching OBS request', async () => {
  const expected = {
    'stream.toggle': { type: 'ToggleStream', data: undefined },
    'record.toggle': { type: 'ToggleRecord', data: undefined },
    'replay.save': { type: 'SaveReplayBuffer', data: undefined },
    'virtualcam.toggle': { type: 'ToggleVirtualCam', data: undefined },
    'scene.set': { type: 'SetCurrentProgramScene', data: { sceneName: 'Break' } },
    'mic.toggle': { type: 'ToggleInputMute', data: { inputName: 'Mic' } }
  };
  for (const action of OBS_ACTIONS) {
    const { controller, actionsSent } = setup();
    const target = { 'scene.set': 'Break', 'mic.toggle': 'Mic' }[action as string];
    const result = await controller.run(action, target);
    assert.equal(result.ok, true, action);
    assert.deepEqual(actionsSent(), [expected[action]]);
  }
});

test('a missing or unknown target is refused before anything changes in OBS', async () => {
  const { controller, actionsSent } = setup();
  for (const [action, target] of [
    ['scene.set', 'Nope'],
    ['scene.set', undefined],
    ['mic.toggle', 'Nope'],
    ['mic.toggle', 'Overlay'],
    ['mic.toggle', undefined]
  ] as const) {
    const result = await controller.run(action, target);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, 'unknown_target');
  }
  assert.deepEqual(actionsSent(), []);
});

test('with OBS control turned off nothing connects', async () => {
  const { controller, clients } = setup({ enabled: false });
  const state = await controller.state();
  assert.equal(state.available, false);
  assert.equal(state.reason, 'disabled');
  for (const action of OBS_ACTIONS) {
    const result = await controller.run(action, 'Game');
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, 'disabled');
  }
  assert.equal(clients.length, 0);
});

test('a second stream toggle inside the cooldown is refused', async () => {
  const { controller, actionsSent, clock } = setup();
  assert.equal((await controller.run('stream.toggle')).ok, true);
  clock.now += OBS_STREAM_COOLDOWN_MS - 1;
  const second = await controller.run('stream.toggle');
  assert.equal(second.ok, false);
  if (!second.ok) assert.equal(second.code, 'cooldown');
  assert.equal(actionsSent().length, 1);
  clock.now += 1;
  assert.equal((await controller.run('stream.toggle')).ok, true);
});

test('two stream toggles at the same moment send only one', async () => {
  const { controller, actionsSent } = setup();
  const results = await Promise.all([
    controller.run('stream.toggle'),
    controller.run('stream.toggle')
  ]);
  assert.deepEqual(results.map((result) => result.ok).sort(), [false, true]);
  assert.equal(actionsSent().length, 1);
});

test('OBS being closed or refusing the password is a reason, not an exception', async () => {
  const down = setup({ connectError: () => new Error('ECONNREFUSED') });
  assert.equal((await down.controller.state()).reason, 'not_running');
  const result = await down.controller.run('record.toggle');
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'not_running');

  const locked = setup({ connectError: () => new ObsAuthError('OBS authentication failed') });
  assert.equal((await locked.controller.state()).reason, 'auth_failed');
});

test('polling backs off while OBS is down, but a tap tries at once', async () => {
  let down = true;
  const { controller, clients, clock } = setup({
    connectError: () => (down ? new Error('ECONNREFUSED') : null)
  });
  await controller.state();
  await controller.state();
  assert.equal(clients.length, 1);
  clock.now += 1_000;
  await controller.state();
  assert.equal(clients.length, 2);
  clock.now += 1_000;
  await controller.state();
  assert.equal(clients.length, 2, 'the wait doubles');

  down = false;
  assert.equal((await controller.run('record.toggle')).ok, true);
  assert.equal((await controller.state()).available, true);
});

test('losing OBS halfway through a state read gives not_running', async () => {
  const holder: { clients: Array<{ connected: boolean }> } = { clients: [] };
  const { controller, clients } = setup({
    reply: (type, data) => {
      if (type === 'GetSceneList') {
        holder.clients[0].connected = false;
        throw new Error('OBS connection closed');
      }
      return obsReply(type, data);
    }
  });
  holder.clients = clients;
  assert.equal((await controller.state()).reason, 'not_running');
});

test('the password never appears in results or failure reports', async () => {
  const { controller, failures } = setup({
    connectError: () => new ObsAuthError('OBS authentication failed')
  });
  const output = JSON.stringify([await controller.state(), await controller.run('replay.save')]);
  assert.equal(output.includes(SECRET), false);
  assert.ok(failures.length > 0);
  assert.equal(failures.join().includes(SECRET), false);
});

test('reset drops the connection so new settings apply', async () => {
  const { controller, clients, settings } = setup();
  await controller.state();
  assert.equal(clients[0].connected, true);
  settings.enabled = false;
  controller.reset();
  assert.equal(clients[0].connected, false);
  assert.equal((await controller.state()).reason, 'disabled');
});

test('parseClientMessage checks OBS messages', () => {
  assert.deepEqual(parseClientMessage({ type: 'obs.state' }), {
    ok: true,
    message: { type: 'obs.state' }
  });
  const parse = (payload: unknown) => parseClientMessage({ type: 'obs.action', payload });
  assert.deepEqual(parse({ action: 'scene.set', target: 'Game' }), {
    ok: true,
    message: { type: 'obs.action', payload: { action: 'scene.set', target: 'Game' } }
  });
  assert.deepEqual(parse({ action: 'stream.toggle', target: 'ignored' }), {
    ok: true,
    message: { type: 'obs.action', payload: { action: 'stream.toggle' } }
  });
  assert.equal(parse({ action: 'scene.set', target: 'x'.repeat(200) }).ok, true);
  for (const bad of [
    undefined,
    {},
    { action: 'StartStream' },
    { action: 'scene.set' },
    { action: 'mic.toggle', target: '' },
    { action: 'scene.set', target: 5 },
    { action: 'scene.set', target: 'x'.repeat(201) }
  ]) {
    assert.equal(parse(bad).ok, false, JSON.stringify(bad));
  }
});

test('owner settings keep a valid OBS choice and drop anything else', () => {
  const parse = (obs: unknown) => parseOwnerSettings(JSON.stringify({ obs })).obs;
  assert.deepEqual(parse({ enabled: true, port: 4460, password: 'x' }), {
    enabled: true,
    port: 4460
  });
  for (const bad of [
    { enabled: 'yes', port: 4455 },
    { enabled: true, port: 80 },
    { enabled: true, port: 70_000 },
    { enabled: true },
    5
  ]) {
    assert.equal(parse(bad), undefined, JSON.stringify(bad));
  }
});

const config: ServerConfig = { port: 0, insecureDevTransport: true, launchers: [] };
const nextMessage = (ws: WebSocket, types: string[]) =>
  new Promise<ServerMessage>((resolve) => {
    const onMessage = (raw: WebSocket.RawData) => {
      const message = JSON.parse(raw.toString()) as ServerMessage;
      if (!types.includes(message.type)) return;
      ws.off('message', onMessage);
      resolve(message);
    };
    ws.on('message', onMessage);
  });

test('a paired phone controls OBS end to end, and other settings keep the OBS choice', async () => {
  const obs = await startFakeObs({
    requireAuth: true,
    respond: (req) =>
      req.requestType === 'GetInputMute'
        ? { inputMuted: false }
        : obsReply(req.requestType, req.requestData)
  });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-obs-'));
  const settingsPath = path.join(dataDir, OWNER_SETTINGS_FILE_NAME);
  saveOwnerSettings(settingsPath, { obs: { enabled: true, port: obs.port } });
  const server = createTapBridgeServer({
    config,
    dataDir,
    host: '127.0.0.1',
    port: 0,
    disableAutoRefresh: true,
    quiet: true,
    masterKeyProvider: { name: 'test', loadOrCreateMasterKey: () => Buffer.alloc(32, 7) }
  });
  try {
    server.secretStore.setSecret(OBS_PASSWORD_KEY, DOC_PASSWORD);
    if (!server.wss.address()) {
      await new Promise<void>((resolve) => server.wss.once('listening', () => resolve()));
    }
    const address = server.wss.address();
    assert.ok(address && typeof address === 'object');
    const { device, credential } = server.registry.createDevice({
      name: 'OBS Phone',
      platform: 'android',
      deviceFingerprint: 'obs-fp'
    });
    const ws = new WebSocket(`ws://127.0.0.1:${address.port}`);
    const challenge = await nextMessage(ws, ['auth.challenge']);
    assert.ok(challenge.type === 'auth.challenge');

    const early = nextMessage(ws, ['error', 'obs.state']);
    ws.send(JSON.stringify({ type: 'obs.state' }));
    const refused = await early;
    assert.ok(refused.type === 'error');
    assert.equal(refused.payload.code, 'unauthorized');
    assert.equal(obs.requests.length, 0);

    const proof = crypto
      .createHmac('sha256', credential)
      .update(`${challenge.payload.nonce}|${device.deviceId}|${challenge.payload.spkiPin}`)
      .digest('hex');
    const authed = nextMessage(ws, ['auth.success']);
    ws.send(
      JSON.stringify({
        type: 'auth.response',
        payload: { deviceId: device.deviceId, nonce: challenge.payload.nonce, proof }
      })
    );
    await authed;

    const ask = (message: unknown) => {
      const reply = nextMessage(ws, ['error', 'obs.state']);
      ws.send(JSON.stringify(message));
      return reply;
    };
    const state = await ask({ type: 'obs.state' });
    assert.ok(state.type === 'obs.state');
    assert.equal(state.payload.currentScene, 'Game');

    const switched = await ask({
      type: 'obs.action',
      payload: { action: 'scene.set', target: 'Break' }
    });
    assert.equal(switched.type, 'obs.state');
    assert.ok(obs.requests.some((req) => req.requestType === 'SetCurrentProgramScene'));

    const unknown = await ask({
      type: 'obs.action',
      payload: { action: 'scene.set', target: 'Nope' }
    });
    assert.ok(unknown.type === 'error');
    assert.equal(unknown.payload.code, 'obs_unknown_target');

    server.handleControlRequest({
      requestId: '1',
      action: 'settings.update',
      settings: { systemActions: { media: false } }
    });
    assert.deepEqual(loadOwnerSettings(settingsPath), {
      systemActions: { media: false },
      obs: { enabled: true, port: obs.port }
    });
    assert.equal(fs.readFileSync(settingsPath, 'utf8').includes(DOC_PASSWORD), false);
    ws.close();
  } finally {
    await server.close();
    await obs.close();
  }
});
