import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createTapBridgeServer } from '../src/index';
import {
  DEFAULT_OBS_SETTINGS,
  OBS_PASSWORD_KEY,
  ObsClientLike,
  createObsController
} from '../src/obsActions';
import { ObsAuthError } from '../src/obsClient';
import {
  OWNER_SETTINGS_FILE_NAME,
  loadOwnerSettings,
  saveOwnerSettings
} from '../src/ownerSettings';
import type { DesktopSettingsSnapshot, ServerConfig } from '../src/types';
import { DOC_PASSWORD, startFakeObs } from './helpers/fakeObs';

const config: ServerConfig = {
  port: 0,
  insecureDevTransport: true,
  allowUnregistered: false,
  allowUnregisteredWebsites: false,
  allowPrivateNetworkWebsites: false,
  launchers: []
};

const reply = (version?: string) => (req: { requestType: string }) => {
  if (req.requestType === 'GetVersion') return version ? { obsVersion: version } : {};
  if (req.requestType === 'GetSceneList') {
    return { currentProgramSceneName: 'A', scenes: [{ sceneName: 'A' }, { sceneName: 'B' }] };
  }
  return {};
};

const controllerFor = (port: number, password: string | undefined, enabled = false) =>
  createObsController({
    getSettings: () => ({ enabled, port }),
    getPassword: () => password
  });

// ---------------------------------------------------------------- controller.test()

test('test() reports the OBS version and scene count, even while OBS control is off', async () => {
  const obs = await startFakeObs({ respond: reply('31.0.2') });
  try {
    const result = await controllerFor(obs.port, undefined, false).test();
    assert.deepEqual(result, { ok: true, message: 'Connected · OBS 31.0 · 2 scenes found' });
    assert.deepEqual(
      obs.requests.map((r) => r.requestType),
      ['GetVersion', 'GetSceneList']
    );
  } finally {
    await obs.close();
  }
});

test('test() uses the singular for one scene and leaves out a missing version', async () => {
  const one = await startFakeObs({
    respond: (req) =>
      req.requestType === 'GetVersion'
        ? { obsVersion: '30.2.3' }
        : { currentProgramSceneName: 'A', scenes: [{ sceneName: 'A' }] }
  });
  const noVersion = await startFakeObs({ respond: reply() });
  try {
    assert.equal(
      (await controllerFor(one.port, undefined).test()).message,
      'Connected · OBS 30.2 · 1 scene found'
    );
    assert.equal(
      (await controllerFor(noVersion.port, undefined).test()).message,
      'Connected · 2 scenes found'
    );
  } finally {
    await one.close();
    await noVersion.close();
  }
});

test('test() sends the saved password and says to check it when OBS refuses', async () => {
  const obs = await startFakeObs({ requireAuth: true, respond: reply('31.0.0') });
  try {
    const good = await controllerFor(obs.port, DOC_PASSWORD).test();
    assert.equal(good.ok, true);
    for (const password of ['wrong-password-123', undefined]) {
      const bad = await controllerFor(obs.port, password).test();
      assert.equal(bad.ok, false);
      assert.match(bad.message, /check the .*password/i);
      assert.ok(!bad.message.includes('wrong-password-123'));
    }
  } finally {
    await obs.close();
  }
});

test('test() says TapBridge cannot reach OBS when nothing is listening', async () => {
  const obs = await startFakeObs({});
  const port = obs.port;
  await obs.close();
  const result = await controllerFor(port, 'secret-value').test();
  assert.equal(result.ok, false);
  assert.equal(
    result.message,
    `TapBridge can't reach OBS on port ${port}. Open OBS and turn on its WebSocket server.`
  );
});

test('test() never rejects or leaks a raw error, and always closes its client', async () => {
  let closed = 0;
  const failing = (connect: () => Promise<void>, request?: () => Promise<never>) =>
    createObsController({
      getSettings: () => ({ enabled: false, port: 4455 }),
      getPassword: () => 'topsecret',
      createClient: (): ObsClientLike => ({
        connected: true,
        connect,
        request: request ?? (async () => ({}) as never),
        close: () => {
          closed += 1;
        }
      })
    });
  const cases = [
    failing(async () => {
      throw new Error('ECONNREFUSED 127.0.0.1:4455 topsecret');
    }),
    failing(async () => {
      throw new ObsAuthError('bad');
    }),
    failing(
      async () => undefined,
      async () => {
        throw new Error('boom topsecret');
      }
    )
  ];
  for (const controller of cases) {
    const result = await controller.test();
    assert.equal(result.ok, false);
    assert.ok(!/topsecret|ECONNREFUSED|boom/.test(result.message), result.message);
  }
  assert.equal(closed, cases.length);
});

test('test() leaves the shared connection and its retry timing alone', async () => {
  const obs = await startFakeObs({ respond: reply('31.0.0') });
  let shared = 0;
  const controller = createObsController({
    getSettings: () => ({ enabled: true, port: obs.port }),
    getPassword: () => undefined,
    createClient: (options): ObsClientLike => {
      shared += 1;
      const client = {
        connected: false,
        connect: async () => {
          client.connected = true;
        },
        request: async () => ({}) as never,
        close: () => {
          client.connected = false;
        },
        port: options.port
      };
      return client;
    }
  });
  try {
    await controller.state();
    assert.equal(shared, 1);
    await controller.test();
    assert.equal(shared, 2, 'test() makes its own client');
    await controller.state();
    assert.equal(shared, 2, 'the shared client is still connected and was not replaced');
  } finally {
    controller.close();
    await obs.close();
  }
});

// ---------------------------------------------------------------- server control actions

const withServer = async (
  opts: { saved?: boolean; obsPort?: number },
  body: (ctx: {
    server: ReturnType<typeof createTapBridgeServer>;
    dataDir: string;
    settingsPath: string;
  }) => Promise<void>
) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-obscfg-'));
  const settingsPath = path.join(dataDir, OWNER_SETTINGS_FILE_NAME);
  saveOwnerSettings(settingsPath, { systemActions: { power: true } });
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
    await body({ server, dataDir, settingsPath });
  } finally {
    await server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
};

const configure = (
  server: ReturnType<typeof createTapBridgeServer>,
  payload: Record<string, unknown>
) =>
  server.handleControlRequest({
    requestId: 'c1',
    action: 'obs.configure',
    ...payload
  } as never);

const snapshotOf = (server: ReturnType<typeof createTapBridgeServer>) =>
  (
    server.handleControlRequest({ requestId: 's', action: 'state.get' }).data as {
      settings: DesktopSettingsSnapshot;
    }
  ).settings;

test('the settings snapshot starts with OBS off, the default port and no password', async () => {
  await withServer({}, async ({ server }) => {
    assert.deepEqual(snapshotOf(server).obs, {
      enabled: DEFAULT_OBS_SETTINGS.enabled,
      port: DEFAULT_OBS_SETTINGS.port,
      hasPassword: false
    });
  });
});

test('obs.configure saves the choice, keeps other settings, and stores the password only in the vault', async () => {
  await withServer({}, async ({ server, dataDir, settingsPath }) => {
    const res = configure(server, { enabled: true, port: 4466, password: 'hunter2-hunter2' });
    assert.equal(res.ok, true);
    assert.deepEqual((res.data as DesktopSettingsSnapshot).obs, {
      enabled: true,
      port: 4466,
      hasPassword: true
    });
    assert.deepEqual(snapshotOf(server).obs, { enabled: true, port: 4466, hasPassword: true });
    const saved = loadOwnerSettings(settingsPath);
    assert.deepEqual(saved.obs, { enabled: true, port: 4466 });
    assert.deepEqual(saved.systemActions, { power: true });
    assert.equal(server.secretStore.getSecret(OBS_PASSWORD_KEY), 'hunter2-hunter2');
    // The password is in no reply, snapshot, activity line or file outside the encrypted vault.
    const everything = JSON.stringify([
      res,
      server.handleControlRequest({ requestId: 's', action: 'state.get' })
    ]);
    assert.ok(!everything.includes('hunter2-hunter2'));
    for (const entry of fs.readdirSync(dataDir, { recursive: true }) as string[]) {
      const file = path.join(dataDir, entry);
      if (!fs.statSync(file).isFile() || entry.includes('secrets.vault')) continue;
      assert.ok(!fs.readFileSync(file, 'utf8').includes('hunter2-hunter2'), entry);
    }
  });
});

test('an undefined password keeps the saved one, an empty string removes it, text replaces it', async () => {
  await withServer({}, async ({ server }) => {
    configure(server, { enabled: true, port: 4455, password: 'first-pass' });
    assert.equal(configure(server, { enabled: true, port: 4456 }).ok, true);
    assert.equal(server.secretStore.getSecret(OBS_PASSWORD_KEY), 'first-pass');
    assert.equal(snapshotOf(server).obs.hasPassword, true);
    configure(server, { enabled: true, port: 4456, password: 'second-pass' });
    assert.equal(server.secretStore.getSecret(OBS_PASSWORD_KEY), 'second-pass');
    configure(server, { enabled: true, port: 4456, password: '' });
    assert.equal(server.secretStore.getSecret(OBS_PASSWORD_KEY), null);
    assert.equal(snapshotOf(server).obs.hasPassword, false);
  });
});

test('obs.configure rejects bad input without changing anything', async () => {
  await withServer({}, async ({ server, settingsPath }) => {
    configure(server, { enabled: true, port: 4455, password: 'keep-me' });
    const before = fs.readFileSync(settingsPath, 'utf8');
    const bad: Array<Record<string, unknown>> = [
      { enabled: 'yes', port: 4455 },
      { enabled: true, port: 80 },
      { enabled: true, port: 70_000 },
      { enabled: true, port: 4455.5 },
      { enabled: true, port: '4455' },
      { enabled: true },
      { enabled: true, port: 4455, password: 12345 },
      { enabled: true, port: 4455, password: null },
      { enabled: true, port: 4455, password: 'x'.repeat(257) }
    ];
    for (const payload of bad) {
      const res = configure(server, payload);
      assert.equal(res.ok, false, JSON.stringify(payload));
      assert.ok(!JSON.stringify(res).includes('xxxxxxxx'));
    }
    assert.equal(fs.readFileSync(settingsPath, 'utf8'), before);
    assert.equal(server.secretStore.getSecret(OBS_PASSWORD_KEY), 'keep-me');
    const longEnough = configure(server, { enabled: true, port: 4455, password: 'x'.repeat(256) });
    assert.equal(longEnough.ok, true);
  });
});

test('if the settings file cannot be saved the old password and settings stay in force', async () => {
  await withServer({}, async ({ server, dataDir, settingsPath }) => {
    configure(server, { enabled: false, port: 4455, password: 'old-pass' });
    // A directory where the temp file goes makes the save fail.
    fs.mkdirSync(`${settingsPath}.tmp`);
    const res = configure(server, { enabled: true, port: 4470, password: 'new-pass' });
    assert.equal(res.ok, false);
    assert.ok(typeof res.error === 'string' && res.error.length > 0);
    assert.ok(!JSON.stringify(res).includes('new-pass'));
    assert.equal(server.secretStore.getSecret(OBS_PASSWORD_KEY), 'old-pass');
    assert.deepEqual(snapshotOf(server).obs, { enabled: false, port: 4455, hasPassword: true });
    assert.deepEqual(loadOwnerSettings(settingsPath).obs, { enabled: false, port: 4455 });
    assert.ok(fs.existsSync(dataDir));
  });
});

test('if the settings file cannot be saved a first-time password is removed again', async () => {
  await withServer({}, async ({ server, settingsPath }) => {
    fs.mkdirSync(`${settingsPath}.tmp`);
    const res = configure(server, { enabled: true, port: 4470, password: 'new-pass' });
    assert.equal(res.ok, false);
    assert.equal(server.secretStore.getSecret(OBS_PASSWORD_KEY), null);
    assert.equal(snapshotOf(server).obs.hasPassword, false);
  });
});

test('new settings apply without a restart and an activity line records on/off changes only', async () => {
  const obs = await startFakeObs({ respond: reply('31.0.0') });
  await withServer({}, async ({ server }) => {
    const activity = () =>
      (
        server.handleControlRequest({ requestId: 's', action: 'state.get' }).data as {
          activity: { message: string }[];
        }
      ).activity.map((entry) => entry.message);
    configure(server, { enabled: true, port: obs.port });
    assert.ok(activity().includes('OBS control turned on'));
    configure(server, { enabled: true, port: obs.port, password: 'a-password' });
    assert.equal(activity().filter((m) => m.startsWith('OBS control')).length, 1);
    configure(server, { enabled: false, port: obs.port });
    assert.ok(activity().includes('OBS control turned off'));
    assert.ok(!activity().some((m) => m.includes('a-password')));
  });
  await obs.close();
});

test('obs.test runs against the saved port and password and never leaks them', async () => {
  const obs = await startFakeObs({ requireAuth: true, respond: reply('31.0.1') });
  await withServer({}, async ({ server }) => {
    configure(server, { enabled: false, port: obs.port, password: DOC_PASSWORD });
    const res = await server.handleControlRequestAsync({ requestId: 't', action: 'obs.test' });
    assert.deepEqual(res, {
      ok: true,
      data: { ok: true, message: 'Connected · OBS 31.0 · 2 scenes found' }
    });
    configure(server, { enabled: false, port: obs.port, password: 'wrong-password-1' });
    const bad = await server.handleControlRequestAsync({ requestId: 't', action: 'obs.test' });
    assert.equal((bad.data as { ok: boolean }).ok, false);
    assert.ok(!JSON.stringify(bad).includes('wrong-password-1'));
  });
  await obs.close();
});

test('saved OBS settings and password survive a restart', async () => {
  await withServer({}, async ({ server, dataDir }) => {
    configure(server, { enabled: true, port: 4480, password: 'persisted-pass' });
    const again = createTapBridgeServer({
      config,
      dataDir,
      host: '127.0.0.1',
      port: 0,
      disableAutoRefresh: true,
      quiet: true,
      masterKeyProvider: { name: 'test', loadOrCreateMasterKey: () => Buffer.alloc(32, 7) }
    });
    try {
      assert.deepEqual(snapshotOf(again).obs, { enabled: true, port: 4480, hasPassword: true });
    } finally {
      await again.close();
    }
  });
});

test('an unreadable saved password can be replaced or removed', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-obscfg-'));
  const corrupt = {
    version: 1,
    entries: { [OBS_PASSWORD_KEY]: { iv: 'AA==', tag: 'AA==', data: 'AA==' } }
  };
  const open = () =>
    createTapBridgeServer({
      config,
      dataDir,
      host: '127.0.0.1',
      port: 0,
      disableAutoRefresh: true,
      quiet: true,
      masterKeyProvider: { name: 'test', loadOrCreateMasterKey: () => Buffer.alloc(32, 7) }
    });
  fs.writeFileSync(path.join(dataDir, 'secrets.vault.json'), JSON.stringify(corrupt));
  const server = open();
  try {
    assert.throws(() => server.secretStore.getSecret(OBS_PASSWORD_KEY));
    assert.equal(snapshotOf(server).obs.hasPassword, false);
    const res = configure(server, { enabled: true, port: 4455, password: 'fresh-pass' });
    assert.equal(res.ok, true);
    assert.equal(server.secretStore.getSecret(OBS_PASSWORD_KEY), 'fresh-pass');
    assert.equal(snapshotOf(server).obs.hasPassword, true);
    // The same holds when the unreadable password is removed instead.
    fs.writeFileSync(path.join(dataDir, 'secrets.vault.json'), JSON.stringify(corrupt));
    assert.equal(configure(server, { enabled: true, port: 4455, password: '' }).ok, true);
    assert.equal(server.secretStore.getSecret(OBS_PASSWORD_KEY), null);
  } finally {
    await server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
