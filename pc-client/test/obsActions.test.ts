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
import { ObsAuthError, ObsUnconfirmedError } from '../src/obsClient';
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
    inputs: [{ name: 'Mic', muted: true }],
    streamMs: null,
    recordMs: null,
    recordPaused: false,
    virtualCam: null,
    replayBuffer: null,
    micInput: null
  });
});

/** An OBS that reports durations, the optional outputs and its special mic inputs. */
const richReply =
  (extra: Record<string, (data?: unknown) => unknown> = {}) =>
  (type: string, data?: unknown): unknown => {
    if (extra[type]) return extra[type](data);
    switch (type) {
      case 'GetStreamStatus':
        return { outputActive: true, outputDuration: 61_000 };
      case 'GetRecordStatus':
        return { outputActive: true, outputPaused: true, outputDuration: 5_000 };
      case 'GetVirtualCamStatus':
        return { outputActive: true };
      case 'GetReplayBufferStatus':
        return { outputActive: false };
      case 'GetSpecialInputs':
        return { desktop1: 'Desktop Audio', mic1: 'Mic', mic2: null };
      default:
        return obsReply(type, data);
    }
  };

test('state reports running times, pause, the optional outputs and the mic', async () => {
  const { controller } = setup({ reply: richReply() });
  const state = await controller.state();
  assert.equal(state.streamMs, 61_000);
  assert.equal(state.recordMs, 5_000);
  assert.equal(state.recordPaused, true);
  assert.equal(state.virtualCam, true);
  assert.equal(state.replayBuffer, false);
  assert.equal(state.micInput, 'Mic');
});

test('times are null while an output is off, and pause only counts while recording', async () => {
  const { controller } = setup({
    reply: richReply({
      GetStreamStatus: () => ({ outputActive: false, outputDuration: 9_000 }),
      GetRecordStatus: () => ({ outputActive: false, outputPaused: true, outputDuration: 9_000 })
    })
  });
  const state = await controller.state();
  assert.equal(state.streamMs, null);
  assert.equal(state.recordMs, null);
  assert.equal(state.recordPaused, false);
});

test('a bad duration is null rather than a made-up time', async () => {
  for (const bad of [-5, 'soon', Number.NaN, undefined]) {
    const { controller } = setup({
      reply: richReply({ GetStreamStatus: () => ({ outputActive: true, outputDuration: bad }) })
    });
    assert.equal((await controller.state()).streamMs, null, String(bad));
  }
});

test('outputs OBS refuses to report are null and do not break the state', async () => {
  const refuse = () => {
    throw new Error('OBS GetReplayBufferStatus failed: replay buffer is not enabled');
  };
  const { controller } = setup({
    reply: richReply({
      GetVirtualCamStatus: refuse,
      GetReplayBufferStatus: refuse,
      GetSpecialInputs: refuse
    })
  });
  const state = await controller.state();
  assert.equal(state.available, true);
  assert.equal(state.virtualCam, null);
  assert.equal(state.replayBuffer, null);
  assert.equal(state.micInput, null);
  assert.equal(state.scenes.length, 2);
});

test('losing OBS while reading an optional output gives not_running', async () => {
  const holder: { clients: Array<{ connected: boolean }> } = { clients: [] };
  const { controller, clients } = setup({
    reply: richReply({
      GetVirtualCamStatus: () => {
        holder.clients[holder.clients.length - 1].connected = false;
        throw new Error('OBS connection closed');
      }
    })
  });
  holder.clients = clients;
  assert.equal((await controller.state()).reason, 'not_running');
});

test('the mic is the first mic slot that is a readable input with audio', async () => {
  const { controller } = setup({
    reply: richReply({
      GetSpecialInputs: () => ({ mic1: 'Gone', mic2: 'Overlay', mic3: 'Mic', mic4: 'Other' }),
      GetInputMute: (data) => {
        const name = (data as { inputName: string }).inputName;
        if (name === 'Mic') return { inputMuted: false };
        throw new Error('No such input or no audio');
      }
    })
  });
  const state = await controller.state();
  assert.equal(state.micInput, 'Mic');
  assert.deepEqual(state.inputs, [{ name: 'Mic', muted: false }]);
});

test('the mic and its mute state are right even beyond the input cap', async () => {
  const many = bigReply(300, () => true);
  const { controller } = setup({
    reply: (type, data) => {
      if (type === 'GetSpecialInputs') return { mic1: 'Input 280' };
      if (type === 'GetInputMute' && (data as { inputName: string }).inputName === 'Input 280') {
        return { inputMuted: true };
      }
      return many(type, data);
    }
  });
  const state = await controller.state();
  assert.equal(state.micInput, 'Input 280');
  assert.equal(state.inputs.length, 50);
  assert.deepEqual(
    state.inputs.find((input) => input.name === 'Input 280'),
    { name: 'Input 280', muted: true }
  );
});

test('state with retry skips the reconnect wait that polling keeps', async () => {
  let down = true;
  const { controller, clients } = setup({
    connectError: () => (down ? new Error('ECONNREFUSED') : null)
  });
  await controller.state();
  down = false;
  assert.equal((await controller.state()).available, false, 'polling still waits');
  assert.equal(clients.length, 1);
  assert.equal((await controller.state({ retry: true })).available, true);
  assert.equal(clients.length, 2);
});

test('a request OBS never confirmed is unconfirmed, not failed', async () => {
  for (const make of [
    () => new ObsUnconfirmedError('OBS request ToggleRecord timed out'),
    () => new ObsUnconfirmedError('OBS connection closed')
  ]) {
    const { controller } = setup({
      reply: (type, data) => {
        if (type === 'ToggleRecord') throw make();
        return obsReply(type, data);
      }
    });
    const result = await controller.run('record.toggle');
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, 'unconfirmed');
      assert.equal(result.message, "OBS didn't confirm that. Check OBS before you try again.");
    }
  }
});

test('a clear refusal stays failed and a connection that was already gone stays not_running', async () => {
  const refused = setup({
    reply: (type, data) => {
      if (type === 'ToggleRecord') throw new Error('OBS ToggleRecord failed: no');
      return obsReply(type, data);
    }
  });
  const failed = await refused.controller.run('record.toggle');
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.equal(failed.code, 'failed');

  const holder: { clients: Array<{ connected: boolean }> } = { clients: [] };
  const gone = setup({
    reply: (type, data) => {
      if (type === 'ToggleRecord') {
        holder.clients[0].connected = false;
        throw new Error('OBS is not connected');
      }
      return obsReply(type, data);
    }
  });
  holder.clients = gone.clients;
  const lost = await gone.controller.run('record.toggle');
  assert.equal(lost.ok, false);
  if (!lost.ok) assert.equal(lost.code, 'not_running');
});

test('a read that times out before the action is not reported as unconfirmed', async () => {
  const { controller } = setup({
    reply: (type, data) => {
      if (type === 'GetSceneList') throw new ObsUnconfirmedError('OBS request timed out');
      return obsReply(type, data);
    }
  });
  const result = await controller.run('scene.set', 'Break');
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.code, 'failed');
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

test('a phone revoked while its action waits sends nothing and starts no cooldown', async () => {
  const { controller, actionsSent } = setup();
  const refused = await controller.run('stream.toggle', undefined, () => false);
  assert.equal(refused.ok, false);
  if (!refused.ok) {
    assert.equal(refused.code, 'not_allowed');
    assert.equal(refused.message, 'This phone is no longer allowed to control the PC');
  }
  assert.deepEqual(actionsSent(), []);
  const next = await controller.run('stream.toggle', undefined, () => true);
  assert.equal(next.ok, true);
  assert.equal(actionsSent().length, 1);
});

test('the permission check runs after the target is validated, right before sending', async () => {
  const order: string[] = [];
  const { controller, sent } = setup();
  const result = await controller.run('scene.set', 'Break', () => {
    order.push(sent.map((entry) => entry.type).join(','));
    return true;
  });
  assert.equal(result.ok, true);
  assert.equal(order.length, 1);
  assert.ok(order[0].includes('GetSceneList'));
  assert.equal(order[0].includes('SetCurrentProgramScene'), false);
});

test('losing OBS while reading inputs gives not_running, not a state without inputs', async () => {
  const holder: { clients: Array<{ connected: boolean }> } = { clients: [] };
  const { controller, clients } = setup({
    reply: (type, data) => {
      if (type === 'GetInputMute') {
        holder.clients[holder.clients.length - 1].connected = false;
        throw new Error('OBS connection closed');
      }
      return obsReply(type, data);
    }
  });
  holder.clients = clients;
  const state = await controller.state();
  assert.equal(state.available, false);
  assert.equal(state.reason, 'not_running');
  const run = await controller.run('mic.toggle', 'Mic');
  assert.equal(run.ok, false);
  if (!run.ok) assert.equal(run.code, 'not_running');
});

const bigReply =
  (inputCount: number, hasAudio: (index: number) => boolean) =>
  (type: string, data?: unknown): unknown => {
    switch (type) {
      case 'GetSceneList':
        return {
          currentProgramSceneName: 'Scene 0',
          scenes: Array.from({ length: 150 }, (_, i) => ({ sceneName: `Scene ${i}` }))
        };
      case 'GetInputList':
        return {
          inputs: Array.from({ length: inputCount }, (_, i) => ({ inputName: `Input ${i}` }))
        };
      case 'GetInputMute': {
        const index = Number((data as { inputName: string }).inputName.split(' ')[1]);
        if (!hasAudio(index)) throw new Error('The specified input does not support audio.');
        return { inputMuted: false };
      }
      default:
        return obsReply(type, data);
    }
  };

test('targets are checked against the full OBS lists, not the capped ones', async () => {
  const { controller, actionsSent, sent } = setup({ reply: bigReply(80, () => true) });
  assert.equal((await controller.run('scene.set', 'Scene 149')).ok, true);
  const mic = await controller.run('mic.toggle', 'Input 79');
  assert.equal(mic.ok, true);
  assert.equal(sent.filter((entry) => entry.type === 'GetInputMute').length, 1);
  assert.equal(actionsSent().length, 2);
  const unknown = await controller.run('mic.toggle', 'Input 80');
  assert.equal(unknown.ok, false);
});

test('state caps what it returns after leaving out inputs without audio', async () => {
  const { controller, sent } = setup({ reply: bigReply(120, (i) => i >= 70) });
  const state = await controller.state();
  assert.equal(state.scenes.length, 100);
  assert.equal(state.inputs.length, 50);
  assert.equal(state.inputs[0].name, 'Input 70');
  assert.ok(sent.filter((entry) => entry.type === 'GetInputMute').length <= 200);
});

test('state never queries more than 200 inputs for mute state', async () => {
  const { controller, sent } = setup({ reply: bigReply(500, () => false) });
  const state = await controller.state();
  assert.equal(state.available, true);
  assert.deepEqual(state.inputs, []);
  assert.equal(sent.filter((entry) => entry.type === 'GetInputMute').length, 200);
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
  assert.deepEqual(parseClientMessage({ type: 'obs.state', payload: { retry: true } }), {
    ok: true,
    message: { type: 'obs.state', payload: { retry: true } }
  });
  assert.deepEqual(parseClientMessage({ type: 'obs.state', payload: { retry: false } }), {
    ok: true,
    message: { type: 'obs.state' }
  });
  for (const bad of [{ retry: 'yes' }, { retry: 1 }, 'retry', 5, []]) {
    assert.equal(parseClientMessage({ type: 'obs.state', payload: bad }).ok, false);
  }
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

type Gate = { promise: Promise<void>; open: () => void };
const makeGate = (): Gate => {
  let open = () => {};
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
};

const idleObsState = {
  available: true,
  streaming: false,
  recording: false,
  currentScene: 'Game',
  scenes: ['Game'],
  inputs: []
};

/** A server with a stand-in OBS controller and one paired, authenticated phone. */
const withPairedPhone = async (
  obsController: NonNullable<Parameters<typeof createTapBridgeServer>[0]>['obsController'],
  body: (ws: WebSocket, received: ServerMessage[]) => Promise<void>
) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-obs-'));
  const server = createTapBridgeServer({
    config,
    dataDir,
    host: '127.0.0.1',
    port: 0,
    disableAutoRefresh: true,
    quiet: true,
    obsController,
    masterKeyProvider: { name: 'test', loadOrCreateMasterKey: () => Buffer.alloc(32, 7) }
  });
  try {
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
    const received: ServerMessage[] = [];
    ws.on('message', (raw) => received.push(JSON.parse(raw.toString()) as ServerMessage));
    const challenge = await nextMessage(ws, ['auth.challenge']);
    assert.ok(challenge.type === 'auth.challenge');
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
    received.length = 0;
    await body(ws, received);
    ws.close();
  } finally {
    await server.close();
  }
};

const waitFor = async (condition: () => boolean, label: string) => {
  const deadline = Date.now() + 3_000;
  while (!condition()) {
    if (Date.now() > deadline) assert.fail(`Timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
};

const obsTypes = (received: ServerMessage[]) =>
  received.filter((m) => m.type.startsWith('obs.') || m.type === 'error').map((m) => m.type);

test('overlapping OBS messages on one connection are handled and answered in order', async () => {
  const gate = makeGate();
  const calls: string[] = [];
  let stateCalls = 0;
  const controller = {
    state: async () => {
      stateCalls += 1;
      calls.push(`state${stateCalls}`);
      if (stateCalls === 1) await gate.promise;
      return idleObsState;
    },
    run: async (action: string) => {
      calls.push(`run:${action}`);
      return { ok: true as const, message: 'Done' };
    },
    reset: () => {},
    close: () => {}
  };
  await withPairedPhone(controller, async (ws, received) => {
    ws.send(JSON.stringify({ type: 'obs.state' }));
    ws.send(JSON.stringify({ type: 'obs.action', payload: { action: 'replay.save' } }));
    await waitFor(() => calls.length >= 1, 'the first request to start');
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(calls, ['state1']);
    gate.open();
    await waitFor(() => obsTypes(received).length >= 3, 'three replies');
    assert.deepEqual(obsTypes(received), ['obs.state', 'obs.result', 'obs.state']);
    assert.deepEqual(calls, ['state1', 'run:replay.save', 'state2']);
  });
});

test('a failing OBS step does not block the ones after it', async () => {
  let stateCalls = 0;
  const controller = {
    state: async () => {
      stateCalls += 1;
      if (stateCalls === 1) throw new Error('boom');
      return idleObsState;
    },
    run: async () => ({ ok: true as const, message: 'Done' }),
    reset: () => {},
    close: () => {}
  };
  await withPairedPhone(controller, async (ws, received) => {
    ws.send(JSON.stringify({ type: 'obs.state' }));
    ws.send(JSON.stringify({ type: 'obs.state' }));
    await waitFor(() => obsTypes(received).length >= 2, 'two replies');
    assert.deepEqual(obsTypes(received), ['error', 'obs.state']);
    const failure = received.find((m) => m.type === 'error');
    assert.ok(failure && failure.type === 'error');
    assert.equal(failure.payload.code, 'obs_failed');
  });
});

test('a successful action is confirmed with obs.result before the new state', async () => {
  const controller = {
    state: async () => idleObsState,
    run: async () => ({ ok: true as const, message: 'Done' }),
    reset: () => {},
    close: () => {}
  };
  await withPairedPhone(controller, async (ws, received) => {
    ws.send(JSON.stringify({ type: 'obs.action', payload: { action: 'replay.save' } }));
    await waitFor(() => obsTypes(received).length >= 2, 'result and state');
    assert.deepEqual(received[0], {
      type: 'obs.result',
      payload: { action: 'replay.save', ok: true }
    });
    assert.equal(received[1].type, 'obs.state');
  });
});

test('a failed action sends an obs_ error and no obs.result', async () => {
  const controller = {
    state: async () => idleObsState,
    run: async () => ({ ok: false as const, code: 'failed' as const, message: 'nope' }),
    reset: () => {},
    close: () => {}
  };
  await withPairedPhone(controller, async (ws, received) => {
    ws.send(JSON.stringify({ type: 'obs.action', payload: { action: 'replay.save' } }));
    await waitFor(() => received.length >= 1, 'an error');
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(obsTypes(received), ['error']);
  });
});

test('the permission check given to OBS turns false once the phone has gone', async () => {
  const gate = makeGate();
  const verdicts: boolean[] = [];
  const controller = {
    state: async () => idleObsState,
    run: async (_action: string, _target?: string, isAllowed?: () => boolean) => {
      await gate.promise;
      verdicts.push(isAllowed ? isAllowed() : true);
      return { ok: false as const, code: 'not_allowed' as const, message: 'gone' };
    },
    reset: () => {},
    close: () => {}
  };
  await withPairedPhone(controller, async (ws) => {
    ws.send(JSON.stringify({ type: 'obs.action', payload: { action: 'replay.save' } }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    ws.close();
    await new Promise((resolve) => setTimeout(resolve, 100));
    gate.open();
    await waitFor(() => verdicts.length === 1, 'the permission check');
    assert.deepEqual(verdicts, [false]);
  });
});
