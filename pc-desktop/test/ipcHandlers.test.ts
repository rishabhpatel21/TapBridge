import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { DesktopStatePayload, PairingActionGuard } from '../src/desktopBridge';
import { IpcHandlerDeps, createIpcHandlers } from '../src/ipcHandlers';

const DEVICE_ID = 'dev_0123456789abcdef';
const SESSION_ID = '0123456789abcdef0123456789abcdef';

const makeState = (serverStatus: DesktopStatePayload['serverStatus']): DesktopStatePayload =>
  ({
    serverStatus,
    pairing: { state: 'idle' },
    devices: [],
    connectedDeviceIds: [],
    activity: [],
    settings: {}
  }) as unknown as DesktopStatePayload;

const setup = (overrides: Partial<IpcHandlerDeps> = {}) => {
  const requests: Record<string, unknown>[] = [];
  const calls = {
    logsOpened: 0,
    restarts: 0,
    pushed: 0,
    shown: 0,
    pinned: [] as boolean[],
    lastState: null as DesktopStatePayload | null
  };
  let override = false;
  const deps: IpcHandlerDeps = {
    sendControlRequest: async (payload) => {
      requests.push(payload);
      return { ok: true, data: makeState('running') };
    },
    pairingGuard: new PairingActionGuard(),
    getLastState: () => calls.lastState,
    setLastState: (s) => {
      calls.lastState = s;
    },
    buildFallbackState: makeState,
    pushStateToRenderer: () => {
      calls.pushed += 1;
    },
    setTrayPinned: (pinned) => {
      calls.pinned.push(pinned);
    },
    showMainWindow: () => {
      calls.shown += 1;
    },
    isPackaged: () => false,
    getInsecureDevOverride: () => override,
    setInsecureDevOverride: (v) => {
      override = v;
    },
    restartServer: async () => {
      calls.restarts += 1;
    },
    openLogsFolder: async () => {
      calls.logsOpened += 1;
      return '';
    },
    enrichState: async (s) => s,
    ...overrides
  };
  return { handlers: createIpcHandlers(deps), requests, calls };
};

test('every channel exposed by preload.js has a handler and vice versa', () => {
  const preload = fs.readFileSync(path.join(__dirname, '../src/preload.js'), 'utf8');
  const exposed = [...preload.matchAll(/invoke\('(tapbridge:[a-z-]+)'/g)].map((m) => m[1]).sort();
  const handled = Object.keys(setup().handlers).sort();
  assert.deepEqual(handled, exposed);
});

test('open-main shows the window', () => {
  const { handlers, calls } = setup();
  assert.deepEqual(handlers['tapbridge:open-main'](), { ok: true });
  assert.equal(calls.shown, 1);
});

test('get-state returns and remembers the enriched state', async () => {
  const { handlers, calls } = setup();
  const res = (await handlers['tapbridge:get-state']()) as { ok: boolean };
  assert.equal(res.ok, true);
  assert.equal(calls.lastState?.serverStatus, 'running');
});

test('get-state falls back to the last state, then to a starting state, on failure', async () => {
  const failing = {
    sendControlRequest: async () => ({ ok: false, error: 'PC server is not running' })
  };
  const first = setup(failing);
  const res1 = (await first.handlers['tapbridge:get-state']()) as {
    ok: boolean;
    state: DesktopStatePayload;
    error: string;
  };
  assert.equal(res1.ok, false);
  assert.equal(res1.state.serverStatus, 'starting');
  assert.equal(res1.error, 'PC server is not running');

  const second = setup(failing);
  second.calls.lastState = makeState('running');
  const res2 = (await second.handlers['tapbridge:get-state']()) as { state: DesktopStatePayload };
  assert.equal(res2.state.serverStatus, 'running');
});

test('pairing-start clamps the TTL and refreshes the renderer', async () => {
  const { handlers, requests, calls } = setup();
  await handlers['tapbridge:pairing-start'](5);
  assert.equal(requests[0].ttlMs, 30_000);
  assert.equal(calls.pushed, 1);
  await handlers['tapbridge:pairing-start'](9_999_999);
  assert.equal(requests[2].ttlMs, 600_000);
});

test('pairing-start rejects a non-numeric TTL without calling the server', async () => {
  const { handlers, requests } = setup();
  for (const bad of ['120000', NaN, Infinity, {}]) {
    const res = (await handlers['tapbridge:pairing-start'](bad)) as { ok: boolean };
    assert.equal(res.ok, false);
  }
  assert.equal(requests.length, 0);
});

test('pairing-start does not refresh state when the server refuses', async () => {
  const { handlers, calls } = setup({
    sendControlRequest: async () => ({ ok: false, error: 'pairing disabled' })
  });
  const res = (await handlers['tapbridge:pairing-start']()) as { ok: boolean };
  assert.equal(res.ok, false);
  assert.equal(calls.pushed, 0);
});

test('pairing approve and reject validate the session id', async () => {
  const { handlers, requests } = setup();
  for (const channel of ['tapbridge:pairing-approve', 'tapbridge:pairing-reject']) {
    for (const bad of [undefined, '', 'short', 'g'.repeat(32), 42, `${SESSION_ID}; rm -rf /`]) {
      const res = (await handlers[channel](bad)) as { ok: boolean };
      assert.equal(res.ok, false);
    }
  }
  assert.equal(requests.length, 0);
  await handlers['tapbridge:pairing-approve'](SESSION_ID);
  await handlers['tapbridge:pairing-reject'](SESSION_ID);
  assert.deepEqual(
    requests.map((r) => r.action),
    ['pairing.approve', 'pairing.reject']
  );
});

test('a second approve for the same session while one is running is refused', async () => {
  let release!: () => void;
  const { handlers } = setup({
    sendControlRequest: () =>
      new Promise((resolve) => {
        release = () => resolve({ ok: true });
      })
  });
  const first = handlers['tapbridge:pairing-approve'](SESSION_ID) as Promise<unknown>;
  await assert.rejects(
    Promise.resolve(handlers['tapbridge:pairing-approve'](SESSION_ID)),
    /already in progress/
  );
  release();
  await first;
});

test('pairing-cancel accepts an empty session id but rejects a malformed one', async () => {
  const { handlers, requests } = setup();
  await handlers['tapbridge:pairing-cancel']();
  await handlers['tapbridge:pairing-cancel']('');
  await handlers['tapbridge:pairing-cancel'](SESSION_ID);
  const bad = (await handlers['tapbridge:pairing-cancel']('nope')) as { ok: boolean };
  assert.equal(bad.ok, false);
  assert.deepEqual(
    requests.map((r) => r.sessionId),
    [undefined, undefined, SESSION_ID]
  );
});

test('device actions validate the id and map to the right control action', async () => {
  const { handlers, requests } = setup();
  const table: Array<[string, string]> = [
    ['tapbridge:devices-revoke', 'devices.revoke'],
    ['tapbridge:devices-delete', 'devices.delete'],
    ['tapbridge:devices-rotate', 'devices.rotate_credential']
  ];
  for (const [channel, action] of table) {
    for (const bad of [undefined, '', 'dev_zz', '../etc/passwd', 7]) {
      const res = (await handlers[channel](bad)) as { ok: boolean };
      assert.equal(res.ok, false);
    }
    await handlers[channel](DEVICE_ID);
    assert.deepEqual(requests.pop(), { action, deviceId: DEVICE_ID });
  }
  assert.equal(requests.length, 0);
});

test('device actions report a control channel failure instead of throwing', async () => {
  const { handlers } = setup({
    sendControlRequest: async () => {
      throw new Error('IPC closed');
    }
  });
  const res = (await handlers['tapbridge:devices-revoke'](DEVICE_ID)) as {
    ok: boolean;
    error: string;
  };
  assert.deepEqual(res, { ok: false, error: 'IPC closed' });
});

test('devices-rename strips control characters and enforces the length limit', async () => {
  const { handlers, requests } = setup();
  await handlers['tapbridge:devices-rename'](DEVICE_ID, '  Living\u0000 room\n PC ');
  assert.deepEqual(requests[0], {
    action: 'devices.rename',
    deviceId: DEVICE_ID,
    name: 'Living room PC'
  });
  for (const bad of ['', '   ', 'x'.repeat(81)]) {
    const res = (await handlers['tapbridge:devices-rename'](DEVICE_ID, bad)) as { ok: boolean };
    assert.equal(res.ok, false);
  }
  const badId = (await handlers['tapbridge:devices-rename']('nope', 'Name')) as { ok: boolean };
  assert.equal(badId.ok, false);
  assert.equal(requests.length, 1);
});

test('settings-update rejects non-object input', async () => {
  const { handlers, requests } = setup();
  for (const bad of [undefined, null, 'x', 5]) {
    const res = (await handlers['tapbridge:settings-update'](bad)) as { ok: boolean };
    assert.equal(res.ok, false);
  }
  assert.equal(requests.length, 0);
});

test('settings-update passes only typed, clamped values to the server', async () => {
  const { handlers, requests } = setup();
  await handlers['tapbridge:settings-update']({
    pairingEnabled: 'yes',
    pairingTtlMs: 1,
    extra: 'ignored',
    port: 1
  });
  assert.deepEqual(requests[0], {
    action: 'settings.update',
    settings: { pairingEnabled: undefined, pairingTtlMs: 30_000, systemActions: undefined }
  });
  await handlers['tapbridge:settings-update']({ pairingEnabled: false });
  assert.deepEqual(requests[1], {
    action: 'settings.update',
    settings: { pairingEnabled: false, pairingTtlMs: undefined, systemActions: undefined }
  });
});

test('insecure dev transport is refused in packaged builds and never restarts the server', async () => {
  const { handlers, calls, requests } = setup({ isPackaged: () => true });
  const res = (await handlers['tapbridge:settings-update']({ insecureDevTransport: true })) as {
    ok: boolean;
    error: string;
  };
  assert.equal(res.ok, false);
  assert.match(res.error, /packaged/);
  assert.equal(calls.restarts, 0);
  assert.equal(requests.length, 0);
});

test('switching insecure dev transport in an unpackaged build restarts once; no-op when unchanged', async () => {
  const { handlers, calls } = setup();
  const res = await handlers['tapbridge:settings-update']({ insecureDevTransport: true });
  assert.deepEqual(res, { ok: true, restarted: true });
  assert.equal(calls.restarts, 1);
  await handlers['tapbridge:settings-update']({ insecureDevTransport: true });
  assert.equal(calls.restarts, 1);
});

test('logs-open opens the folder and reports a failure message', async () => {
  const ok = setup();
  assert.deepEqual(await ok.handlers['tapbridge:logs-open'](), { ok: true });
  assert.equal(ok.calls.logsOpened, 1);

  const failing = setup({ openLogsFolder: async () => 'No file manager' });
  assert.deepEqual(await failing.handlers['tapbridge:logs-open'](), {
    ok: false,
    error: 'No file manager'
  });

  const throwing = setup({
    openLogsFolder: async () => {
      throw new Error('boom');
    }
  });
  assert.deepEqual(await throwing.handlers['tapbridge:logs-open'](), {
    ok: false,
    error: 'boom'
  });
});

test('settings-update forwards valid phone action switches', async () => {
  const { handlers, requests } = setup();
  const res = (await handlers['tapbridge:settings-update']({
    systemActions: { media: true, volume: true, power: false }
  })) as { ok: boolean };
  assert.equal(res.ok, true);
  const sent = requests[0].settings as { systemActions: unknown };
  assert.deepEqual(sent.systemActions, { media: true, volume: true, power: false });
});

test('settings-update rejects unknown or non-boolean phone action switches', async () => {
  const { handlers, requests } = setup();
  for (const bad of [{ shell: true }, { power: 'yes' }, null, [true], 'power']) {
    const res = (await handlers['tapbridge:settings-update']({ systemActions: bad })) as {
      ok: boolean;
    };
    assert.equal(res.ok, false);
  }
  assert.equal(requests.length, 0);
});

test('tray pin accepts only a boolean', async () => {
  const { handlers, calls } = setup();
  assert.deepEqual(await handlers['tapbridge:tray-set-pinned'](true), { ok: true });
  assert.deepEqual(await handlers['tapbridge:tray-set-pinned'](false), { ok: true });
  for (const bad of ['true', 1, null, undefined, {}, []]) {
    const res = (await handlers['tapbridge:tray-set-pinned'](bad)) as { ok: boolean };
    assert.equal(res.ok, false, String(bad));
  }
  assert.deepEqual(calls.pinned, [true, false]);
});

test('media and volume handlers validate everything before reaching the server', async () => {
  const { handlers, requests } = setup();
  const control = handlers['tapbridge:media-control'];

  await control('spotify.exe', 'next');
  assert.deepEqual(requests.pop(), {
    action: 'media.control',
    playerId: 'spotify.exe',
    command: 'next'
  });

  for (const [id, command] of [
    ['', 'next'],
    ['a'.repeat(300), 'next'],
    [42, 'next'],
    ['a', 'format_disk'],
    ['a', undefined],
    [undefined, 'play']
  ]) {
    const res = (await control(id, command)) as { ok: boolean };
    assert.equal(res.ok, false, `${String(id).slice(0, 10)}/${String(command)}`);
  }
  assert.equal(requests.length, 0);

  await handlers['tapbridge:volume-set'](35);
  assert.deepEqual(requests.pop(), { action: 'volume.set', level: 35 });
  for (const level of [-1, 101, 1.5, '40', null, undefined, Number.NaN]) {
    const res = (await handlers['tapbridge:volume-set'](level)) as { ok: boolean };
    assert.equal(res.ok, false, String(level));
  }
  assert.equal(requests.length, 0);

  await handlers['tapbridge:media-list']();
  await handlers['tapbridge:volume-get']();
  assert.deepEqual(
    requests.map((r) => r.action),
    ['media.list', 'volume.get']
  );
});

test('obs-configure sends only validated values and never echoes the password', async () => {
  const { handlers, requests } = setup();
  const res = await handlers['tapbridge:obs-configure']({
    enabled: true,
    port: 4455,
    password: 'p@ss',
    extra: 'ignored'
  });
  assert.deepEqual(requests.pop(), {
    action: 'obs.configure',
    enabled: true,
    port: 4455,
    password: 'p@ss'
  });
  assert.equal((res as { ok: boolean }).ok, true);

  await handlers['tapbridge:obs-configure']({ enabled: false, port: 1024 });
  assert.deepEqual(requests.pop(), {
    action: 'obs.configure',
    enabled: false,
    port: 1024,
    password: undefined
  });
  await handlers['tapbridge:obs-configure']({ enabled: true, port: 4455, password: '' });
  assert.equal((requests.pop() as { password?: string }).password, '');
});

test('obs-configure rejects bad input before it reaches the server', async () => {
  const { handlers, requests } = setup();
  const secret = 'do-not-echo-this';
  const bad: unknown[] = [
    undefined,
    null,
    'x',
    [],
    { enabled: 'yes', port: 4455 },
    { enabled: true, port: 80, password: secret },
    { enabled: true, port: 65_536, password: secret },
    { enabled: true, port: 4455.5, password: secret },
    { enabled: true, port: '4455', password: secret },
    { enabled: true, port: Number.NaN, password: secret },
    { enabled: true, port: 4455, password: 123 },
    { enabled: true, port: 4455, password: null },
    { enabled: true, port: 4455, password: secret.repeat(40) }
  ];
  for (const input of bad) {
    const res = (await handlers['tapbridge:obs-configure'](input)) as {
      ok: boolean;
      error?: string;
    };
    assert.equal(res.ok, false, JSON.stringify(input)?.slice(0, 60));
    assert.ok(res.error && !JSON.stringify(res).includes(secret));
  }
  assert.equal(requests.length, 0);
  const extra = (await handlers['tapbridge:obs-configure'](
    { enabled: true, port: 4455 },
    'another'
  )) as { ok: boolean };
  assert.equal(extra.ok, true);
});

test('obs-configure turns a server failure into a plain error without the password', async () => {
  const { handlers } = setup({
    sendControlRequest: async () => {
      throw new Error('Control request timed out');
    }
  });
  const res = (await handlers['tapbridge:obs-configure']({
    enabled: true,
    port: 4455,
    password: 'secret-pass'
  })) as { ok: boolean; error: string };
  assert.equal(res.ok, false);
  assert.ok(!res.error.includes('secret-pass'));
});

test('obs-test asks the server to test and returns its result', async () => {
  const sent: Record<string, unknown>[] = [];
  const { handlers } = setup({
    sendControlRequest: async (payload) => {
      sent.push(payload);
      return { ok: true, data: { ok: true, message: 'Connected · 1 scene found' } };
    }
  });
  const res = await handlers['tapbridge:obs-test']();
  assert.deepEqual(sent, [{ action: 'obs.test' }]);
  assert.deepEqual(res, { ok: true, message: 'Connected · 1 scene found' });
});

test('obs-test reports a failed control request as a failed test', async () => {
  const { handlers } = setup({ sendControlRequest: async () => ({ ok: false, error: 'boom' }) });
  const res = (await handlers['tapbridge:obs-test']()) as { ok: boolean; message: string };
  assert.equal(res.ok, false);
  assert.ok(res.message.length > 0);
});

test('settings-update forwards the Move windows switch and rejects a non-boolean one', async () => {
  const { handlers, requests } = setup();
  const ok = (await handlers['tapbridge:settings-update']({
    systemActions: { windows: true }
  })) as { ok: boolean };
  assert.equal(ok.ok, true);
  assert.deepEqual((requests[0].settings as { systemActions: unknown }).systemActions, {
    windows: true
  });
  const bad = (await handlers['tapbridge:settings-update']({
    systemActions: { windows: 'yes' }
  })) as { ok: boolean };
  assert.equal(bad.ok, false);
  assert.equal(requests.length, 1);
});

test('settings-update forwards the Close apps switch and rejects a non-boolean one', async () => {
  const { handlers, requests } = setup();
  const ok = (await handlers['tapbridge:settings-update']({
    systemActions: { apps: true }
  })) as { ok: boolean };
  assert.equal(ok.ok, true);
  assert.deepEqual((requests[0].settings as { systemActions: unknown }).systemActions, {
    apps: true
  });
  const bad = (await handlers['tapbridge:settings-update']({
    systemActions: { apps: 'yes' }
  })) as { ok: boolean };
  assert.equal(bad.ok, false);
  assert.equal(requests.length, 1);
});

test('pairing approve passes a validated replace target and drops a bad one', async () => {
  const { handlers, requests } = setup();
  const target = 'dev_0123456789abcdef';
  await handlers['tapbridge:pairing-approve'](SESSION_ID, target);
  assert.equal(requests.at(-1)?.replaceDeviceId, target);

  const before = requests.length;
  const bad = (await handlers['tapbridge:pairing-approve'](SESSION_ID, 'x; rm -rf /')) as {
    ok: boolean;
  };
  assert.equal(bad.ok, false);
  assert.equal(requests.length, before);
});
