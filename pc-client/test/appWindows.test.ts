import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  CLOSE_COOLDOWN_MS,
  MAX_PENDING_ACTIONS,
  MAX_RUNNING_APPS,
  WINDOWS_SCRIPT,
  BOOTSTRAP_SCRIPT,
  buildPowerShellCommand,
  createAppWindows,
  opaqueAppId,
  isRunningAppAction,
  isValidRunningAppId,
  type AppWindowsDeps,
  type WindowRow
} from '../src/appWindows';
import { parseClientMessage } from '../src/protocol';

const WORD = 'C:\\Program Files\\Microsoft Office\\root\\Office16\\WINWORD.EXE';
const NOTEPAD = 'C:\\Windows\\System32\\notepad.exe';
const PAINT = 'C:\\Users\\someone\\AppData\\Local\\Paint.NET\\paintdotnet.exe';
const SELF_EXE = 'C:\\Program Files\\nodejs\\node.exe';
const ELECTRON = 'C:\\Program Files\\TapBridge\\TapBridge.exe';

const win = (exe: string, extra: Partial<WindowRow> = {}): WindowRow => ({
  exe,
  pid: 1000 + (exe.length % 500),
  desc: '',
  iconic: false,
  front: false,
  monitor: -1,
  ...extra
});

type Call = { mode: string; exePath?: string };

/** A fake PC: a list of window rows plus scripted outcomes for each action. */
const makeDesk = (rows: WindowRow[]) => {
  const desk = {
    rows,
    screens: [] as unknown[],
    calls: [] as Call[],
    listRuns: 0,
    actionOutcome: { focus: 'ok', close: 'ok', force_close: 'ok' } as Record<string, string>,
    // What an action does to the rows. Default: close and force close remove the app's windows.
    removeOnClose: true,
    runScript: async (request: Call): Promise<string> => {
      desk.calls.push(request);
      if (request.mode === 'list') {
        desk.listRuns += 1;
        return JSON.stringify({ windows: desk.rows, screens: desk.screens });
      }
      // Like the real script: it looks at the windows itself and answers not_found when none match.
      if (!desk.rows.some((row) => row.exe === request.exePath)) {
        return JSON.stringify({ status: 'not_found' });
      }
      const outcome = desk.actionOutcome[request.mode] ?? 'ok';
      if (outcome === 'ok' && request.mode !== 'focus') {
        // The script waits for the windows itself and reports still_open if one stays.
        if (!desk.removeOnClose) return JSON.stringify({ status: 'still_open' });
        desk.rows = desk.rows.filter((row) => row.exe !== request.exePath);
      }
      return JSON.stringify({ status: outcome });
    }
  };
  return desk;
};

const makeClock = () => {
  const clock = { time: 1_000_000 };
  return { clock, now: () => clock.time };
};

const setup = (rows: WindowRow[], overrides: Partial<AppWindowsDeps> = {}) => {
  const desk = makeDesk(rows);
  const time = makeClock();
  const logs: unknown[] = [];
  const windows = createAppWindows({
    runScript: desk.runScript,
    now: time.now,
    discoveredApps: async () => [],
    self: { execPath: SELF_EXE, pid: 4242, parentPid: 4141 },
    isClosingEnabled: () => true,
    platform: 'win32',
    onEvent: (event) => logs.push(event),
    ...overrides
  });
  return { desk, time, logs, windows };
};

const idOf = (apps: { id: string }[], index = 0) => apps[index].id;

test('windows are grouped by program and counted', async () => {
  const { windows } = setup([win(WORD), win(WORD), win(NOTEPAD)]);
  const apps = await windows.list();
  assert.equal(apps.length, 2);
  const word = apps.find((app) => app.name.toLowerCase().includes('winword'));
  assert.ok(word);
  assert.equal(word.windows, 2);
  assert.equal(apps.find((app) => app !== word)?.windows, 1);
});

test('at most one app is in front, and the app with the front window wins', async () => {
  const { windows } = setup([
    win(NOTEPAD, { front: true }),
    win(WORD, { front: true }),
    win(PAINT)
  ]);
  const apps = await windows.list();
  assert.equal(apps.filter((app) => app.state === 'front').length, 1);
});

test('no app in front is normal', async () => {
  const { windows } = setup([win(NOTEPAD), win(WORD)]);
  const apps = await windows.list();
  assert.equal(apps.filter((app) => app.state === 'front').length, 0);
  assert.ok(apps.every((app) => app.state === 'open'));
});

test('an app is minimised only when every window is minimised', async () => {
  const { windows } = setup([
    win(NOTEPAD, { iconic: true }),
    win(WORD, { iconic: true }),
    win(WORD, { iconic: false })
  ]);
  const apps = await windows.list();
  const states = Object.fromEntries(apps.map((app) => [app.name.toLowerCase(), app.state]));
  assert.equal(states['notepad'], 'minimised');
  assert.equal(states['winword'], 'open');
});

test('front beats minimised and the front app is listed first', async () => {
  const { windows } = setup([win(WORD), win(NOTEPAD, { front: true, iconic: false })]);
  const apps = await windows.list();
  assert.equal(apps[0].state, 'front');
});

test('system and TapBridge processes are never listed', async () => {
  const excluded = [
    'explorer.exe',
    'ApplicationFrameHost.exe',
    'ShellExperienceHost.exe',
    'StartMenuExperienceHost.exe',
    'SearchHost.exe',
    'SearchApp.exe',
    'TextInputHost.exe',
    'LockApp.exe',
    'LogonUI.exe',
    'consent.exe',
    'PickerHost.exe',
    'CredentialUIBroker.exe',
    'SecurityHealthHost.exe',
    'sihost.exe',
    'ctfmon.exe',
    'dwm.exe',
    'fontdrvhost.exe',
    'csrss.exe',
    'wininit.exe',
    'winlogon.exe',
    'services.exe',
    'lsass.exe',
    'smss.exe',
    'svchost.exe',
    'Taskmgr.exe'
  ].map((name) => win(`C:\\Windows\\System32\\${name}`));
  const { windows } = setup([
    ...excluded,
    win(SELF_EXE),
    win(ELECTRON, { pid: 4141 }),
    win(NOTEPAD)
  ]);
  const apps = await windows.list();
  assert.equal(apps.length, 1);
  assert.equal(apps[0].name.toLowerCase(), 'notepad');
});

test('the process that runs this server and its parent are excluded by pid too', async () => {
  const { windows } = setup([
    win('D:\\dev\\renamed-electron.exe', { pid: 4141 }),
    win('D:\\dev\\renamed-node.exe', { pid: 4242 }),
    win(NOTEPAD)
  ]);
  const apps = await windows.list();
  assert.deepEqual(
    apps.map((app) => app.name.toLowerCase()),
    ['notepad']
  );
});

test('titles, paths and pids never appear in the list or in log events', async () => {
  const rows = [
    { ...win(WORD, { pid: 31337 }), title: 'Secret plan.docx - Word' } as WindowRow,
    win(NOTEPAD)
  ];
  const { windows, logs } = setup(rows);
  const apps = await windows.list();
  await windows.run('force_close', idOf(apps), () => true);
  const text = JSON.stringify([apps, logs]);
  assert.ok(!text.includes('Secret plan'));
  assert.ok(!/Program Files|System32|\\\\|C:\\/i.test(text));
  assert.ok(!text.includes('31337'));
  assert.ok(!/"pid"/.test(text));
});

test('app ids are opaque, stable and 16 hex characters of a hash of the lowercased path', async () => {
  const { windows } = setup([win(PAINT)]);
  const first = await windows.list();
  const again = await setup([win(PAINT.toUpperCase())]).windows.list();
  const expected = `run:${crypto.createHash('sha256').update(PAINT.toLowerCase()).digest('hex').slice(0, 16)}`;
  assert.equal(first[0].id, expected);
  assert.equal(again[0].id, expected);
  assert.match(first[0].id, /^run:[0-9a-f]{16}$/);
  assert.ok(!first[0].id.toLowerCase().includes('paint'));
});

test('a discovered app keeps its name and gives its id as appId, but the id stays opaque', async () => {
  const { windows } = setup([win(WORD, { desc: 'Microsoft Word' })], {
    discoveredApps: async () => [
      { id: 'word-id', name: 'Word', target: 'C:\\Program Files\\Microsoft Office\\winword.exe' }
    ]
  });
  const apps = await windows.list();
  assert.deepEqual(apps, [
    { id: opaqueAppId(WORD), appId: 'word-id', name: 'Word', state: 'open', windows: 1 }
  ]);
});

test('other apps use the exe file description, or a friendly file name', async () => {
  const { windows } = setup([win(PAINT, { desc: 'Paint.NET' }), win(NOTEPAD, { desc: '' })]);
  const names = (await windows.list()).map((app) => app.name).sort();
  assert.deepEqual(names, ['Notepad', 'Paint.NET']);
});

test('the list is capped', async () => {
  const rows = Array.from({ length: MAX_RUNNING_APPS + 10 }, (_, i) =>
    win(`C:\\Apps\\app${i}\\app${i}.exe`)
  );
  const { windows } = setup(rows);
  assert.equal((await windows.list()).length, MAX_RUNNING_APPS);
});

test('two lists at the same time start one PowerShell run, and a result is reused for 1 second', async () => {
  const { windows, desk, time } = setup([win(NOTEPAD)]);
  await Promise.all([windows.list(), windows.list()]);
  assert.equal(desk.listRuns, 1);
  time.clock.time += 900;
  await windows.list();
  assert.equal(desk.listRuns, 1);
  time.clock.time += 200;
  await windows.list();
  assert.equal(desk.listRuns, 2);
});

test('bad JSON gives a clean failure and nothing else', async () => {
  const { windows } = setup([], {
    runScript: async () => 'not json at all C:\\secret\\path.exe'
  });
  await assert.rejects(windows.list(), (error: Error) => {
    assert.ok(!/secret|path\.exe/.test(error.message));
    return true;
  });
  const result = await windows.run('focus', 'run:0123456789abcdef', () => true);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'failed');
});

test('a PowerShell timeout gives a clean failure', async () => {
  const { windows } = setup([], {
    runScript: async () => {
      throw Object.assign(new Error('Command failed: powershell.exe C:\\x'), { killed: true });
    }
  });
  await assert.rejects(windows.list(), /apps open/i);
  const result = await windows.run('close', 'run:0123456789abcdef', () => true);
  assert.equal(result.code, 'failed');
  assert.ok(!result.message.includes('powershell'));
});

test('an unknown id runs nothing', async () => {
  const { windows, desk } = setup([win(NOTEPAD)]);
  const result = await windows.run('force_close', 'run:ffffffffffffffff', () => true);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'not_running');
  assert.ok(desk.calls.every((call) => call.mode === 'list'));
});

test('a known id goes straight to the script, which answers not_found when the app is gone', async () => {
  const { windows, desk } = setup([win(NOTEPAD)]);
  const apps = await windows.list();
  desk.rows = [];
  const result = await windows.run('close', idOf(apps), () => true);
  assert.equal(result.code, 'not_running');
  assert.deepEqual(
    desk.calls.map((call) => call.mode),
    ['list', 'close']
  );
  // Once the script said it is gone, the id is forgotten: a second tap lists again.
  const again = await windows.run('close', idOf(apps), () => true);
  assert.equal(again.code, 'not_running');
  assert.equal(desk.listRuns, 2);
});

test('an unknown id lists once, finds the app and acts on it', async () => {
  const { windows, desk } = setup([win(NOTEPAD)]);
  const result = await windows.run('focus', opaqueAppId(NOTEPAD), () => true);
  assert.equal(result.ok, true);
  assert.deepEqual(
    desk.calls.map((call) => call.mode),
    ['list', 'focus']
  );
});

test('two programs with the same file name keep separate ids, even when the first one exits', async () => {
  const FIRST = 'C:\\Tools\\A\\helper.exe';
  const SECOND = 'C:\\Tools\\B\\helper.exe';
  const { windows, desk } = setup([win(FIRST), win(SECOND)], {
    discoveredApps: async () => [{ id: 'helper-app', name: 'Helper', target: 'helper.exe' }]
  });
  const apps = await windows.list();
  assert.equal(apps.length, 2);
  assert.equal(new Set(apps.map((app) => app.id)).size, 2);
  assert.ok(apps.every((app) => /^run:[0-9a-f]{16}$/.test(app.id)));
  assert.equal(apps.filter((app) => app.appId === 'helper-app').length, 1);
  const firstId = opaqueAppId(FIRST);
  assert.ok(apps.some((app) => app.id === firstId));

  desk.rows = desk.rows.filter((row) => row.exe !== FIRST);
  const stale = await windows.run('force_close', firstId, () => true);
  assert.equal(stale.code, 'not_running');
  // The second program is untouched.
  assert.ok(desk.rows.some((row) => row.exe === SECOND));
  const after = await windows.list();
  assert.equal(after.length, 1);
  assert.equal(after[0].id, opaqueAppId(SECOND));
});

test('the script receives the exe path of the app, never text from the phone', async () => {
  const { windows, desk } = setup([win(NOTEPAD)]);
  const apps = await windows.list();
  await windows.run('close', idOf(apps), () => true);
  const action = desk.calls.find((call) => call.mode === 'close');
  assert.equal(action?.exePath, NOTEPAD);
});

test('closing off runs nothing at all, not even a list', async () => {
  const { windows, desk } = setup([win(NOTEPAD)], { isClosingEnabled: () => false });
  for (const action of ['close', 'force_close'] as const) {
    const result = await windows.run(action, 'run:0123456789abcdef', () => true);
    assert.equal(result.ok, false);
    assert.equal(result.code, 'closing_off');
  }
  assert.equal(desk.calls.length, 0);
});

test('bringing an app to the front works while closing is off', async () => {
  const { windows, desk } = setup([win(NOTEPAD), win(WORD)], { isClosingEnabled: () => false });
  const apps = await windows.list();
  const result = await windows.run('focus', idOf(apps), () => true);
  assert.deepEqual(result.ok, true);
  assert.ok(desk.calls.some((call) => call.mode === 'focus'));
});

test('a phone revoked meanwhile changes nothing', async () => {
  let allowed = true;
  const { windows, desk } = setup([win(NOTEPAD)]);
  const apps = await windows.list();
  const result = await windows.run('close', idOf(apps), () => {
    const value = allowed;
    allowed = false;
    return value;
  });
  assert.equal(result.ok, true);
  const revoked = await setup([win(NOTEPAD)]);
  const list = await revoked.windows.list();
  const refused = await revoked.windows.run('force_close', idOf(list), () => false);
  assert.equal(refused.ok, false);
  assert.ok(revoked.desk.calls.every((call) => call.mode === 'list'));
  assert.ok(desk.calls.some((call) => call.mode === 'close'));
});

test('close succeeds once the windows are gone and reports ok', async () => {
  const { windows } = setup([win(NOTEPAD)]);
  const apps = await windows.list();
  const result = await windows.run('close', idOf(apps), () => true);
  assert.equal(result.ok, true);
  assert.equal(result.code, undefined);
});

test('close reports still_open when the script says a window stayed', async () => {
  const { windows, desk } = setup([win(WORD)]);
  desk.removeOnClose = false;
  const apps = await windows.list();
  const result = await windows.run('close', idOf(apps), () => true);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'still_open');
  assert.equal(result.message, 'Still open. Check your PC.');
  // The wait happens inside the script: the server starts no extra PowerShell run for it.
  assert.deepEqual(
    desk.calls.map((call) => call.mode),
    ['list', 'close']
  );
});

test('force close ends the app, and reports still_open if it stays', async () => {
  const gone = setup([win(NOTEPAD)]);
  const list = await gone.windows.list();
  assert.equal((await gone.windows.run('force_close', idOf(list), () => true)).ok, true);

  const stuck = setup([win(NOTEPAD)]);
  stuck.desk.removeOnClose = false;
  const stuckList = await stuck.windows.list();
  const result = await stuck.windows.run('force_close', idOf(stuckList), () => true);
  assert.equal(result.code, 'still_open');
});

test('a second close or force close inside the cooldown is refused and runs nothing', async () => {
  const { windows, desk, time } = setup([win(NOTEPAD), win(WORD)]);
  const apps = await windows.list();
  const first = await windows.run(
    'close',
    apps.find((app) => app.name === 'Notepad')!.id,
    () => true
  );
  assert.equal(first.ok, true);
  const before = desk.calls.length;
  const second = await windows.run(
    'force_close',
    apps.find((app) => app.name !== 'Notepad')!.id,
    () => true
  );
  assert.equal(second.code, 'cooldown');
  assert.equal(desk.calls.length, before);
  time.clock.time += CLOSE_COOLDOWN_MS + 1;
  const third = await windows.run(
    'force_close',
    apps.find((app) => app.name !== 'Notepad')!.id,
    () => true
  );
  assert.equal(third.ok, true);
});

test('focus is not held back by the close cooldown', async () => {
  const { windows } = setup([win(NOTEPAD), win(WORD)]);
  const apps = await windows.list();
  await windows.run('close', apps.find((app) => app.name === 'Notepad')!.id, () => true);
  const other = apps.find((app) => app.name !== 'Notepad')!;
  assert.equal((await windows.run('focus', other.id, () => true)).ok, true);
});

test('a refused focus says Windows kept it in the background', async () => {
  const { windows, desk } = setup([win(NOTEPAD)]);
  desk.actionOutcome.focus = 'blocked';
  const apps = await windows.list();
  const result = await windows.run('focus', idOf(apps), () => true);
  assert.equal(result.code, 'blocked');
  assert.equal(result.message, "Windows kept it in the background. Click it on your PC's taskbar.");
});

test('access denied reports that Windows does not let TapBridge control the app', async () => {
  const { windows, desk } = setup([win(NOTEPAD)]);
  desk.actionOutcome.close = 'denied';
  const apps = await windows.list();
  const result = await windows.run('close', idOf(apps), () => true);
  assert.equal(result.code, 'blocked');
  assert.equal(result.message, "Windows doesn't let TapBridge control this app.");
});

test('every close and force close is reported with the app name and outcome only', async () => {
  const { windows, logs } = setup([win(NOTEPAD, { pid: 777 })]);
  const apps = await windows.list();
  await windows.run('force_close', idOf(apps), () => true);
  assert.deepEqual(logs, [{ action: 'force_close', app: 'Notepad', ok: true }]);
});

test('actions run one at a time', async () => {
  const order: string[] = [];
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const { windows } = setup([win(NOTEPAD), win(WORD)], {
    runScript: async (request) => {
      order.push(`start ${request.mode}`);
      if (request.mode === 'focus') await gate;
      order.push(`end ${request.mode}`);
      return request.mode === 'list'
        ? JSON.stringify({ windows: [win(NOTEPAD), win(WORD)], screens: [] })
        : JSON.stringify({ status: 'ok' });
    }
  });
  const apps = await windows.list();
  const a = windows.run('focus', idOf(apps), () => true);
  const b = windows.run('focus', idOf(apps, 1), () => true);
  await new Promise((resolve) => setImmediate(resolve));
  release();
  await Promise.all([a, b]);
  const focusStarts = order.filter((entry) => entry.startsWith('start focus')).length;
  assert.equal(focusStarts, 2);
  assert.ok(order.indexOf('end focus') < order.lastIndexOf('start focus'));
});

test('the PowerShell script is fixed text: values only arrive through environment variables', () => {
  const command = buildPowerShellCommand({ mode: 'close', exePath: 'C:\\x y\\"quote".exe' });
  assert.equal(command.file, 'powershell.exe');
  assert.ok(command.args.includes('-NoProfile'));
  assert.ok(command.args.includes('-NonInteractive'));
  assert.equal(command.env.TAPBRIDGE_WIN_MODE, 'close');
  assert.equal(command.env.TAPBRIDGE_WIN_EXE, 'C:\\x y\\"quote".exe');
  const line = Buffer.from(command.args[command.args.length - 1], 'base64').toString('utf16le');
  assert.equal(line, BOOTSTRAP_SCRIPT);
  assert.equal(command.env.TAPBRIDGE_WIN_SCRIPT, WINDOWS_SCRIPT);
  assert.ok(!WINDOWS_SCRIPT.includes('quote'));
  assert.ok(!line.includes('quote'));
  const list = buildPowerShellCommand({ mode: 'list' });
  assert.equal(list.env.TAPBRIDGE_WIN_EXE, '');
});

test('the script maps Store app frames to the real process and never acts on the frame itself', () => {
  assert.match(WINDOWS_SCRIPT, /Windows\.UI\.Core\.CoreWindow/);
  assert.match(WINDOWS_SCRIPT, /ApplicationFrameHost/);
});

test('the script compares the exe path again on the same handle before ending a process', () => {
  assert.match(WINDOWS_SCRIPT, /QueryFullProcessImageName/);
  assert.match(WINDOWS_SCRIPT, /TerminateProcess/);
});

test('running app actions and ids are validated', () => {
  assert.equal(isRunningAppAction('focus'), true);
  assert.equal(isRunningAppAction('close'), true);
  assert.equal(isRunningAppAction('force_close'), true);
  assert.equal(isRunningAppAction('kill'), false);
  assert.equal(isRunningAppAction(undefined), false);
  assert.equal(isValidRunningAppId('a'), true);
  assert.equal(isValidRunningAppId('a'.repeat(128)), true);
  assert.equal(isValidRunningAppId('a'.repeat(129)), false);
  assert.equal(isValidRunningAppId(''), false);
  assert.equal(isValidRunningAppId(5), false);
});

test('protocol accepts running.list and running.action', () => {
  assert.deepEqual(parseClientMessage({ type: 'running.list' }), {
    ok: true,
    message: { type: 'running.list' }
  });
  assert.deepEqual(
    parseClientMessage({
      type: 'running.action',
      payload: { action: 'force_close', id: 'run:ab' }
    }),
    {
      ok: true,
      message: { type: 'running.action', payload: { action: 'force_close', id: 'run:ab' } }
    }
  );
});

test('protocol rejects malformed running messages', () => {
  const bad: Record<string, unknown>[] = [
    { type: 'running.action' },
    { type: 'running.action', payload: null },
    { type: 'running.action', payload: { action: 'kill', id: 'x' } },
    { type: 'running.action', payload: { action: 'close' } },
    { type: 'running.action', payload: { action: 'close', id: '' } },
    { type: 'running.action', payload: { action: 'close', id: 'x'.repeat(129) } },
    { type: 'running.action', payload: { action: 'close', id: 12 } },
    { type: 'running.action', payload: [] }
  ];
  for (const message of bad) {
    assert.equal(parseClientMessage(message).ok, false, JSON.stringify(message));
  }
});

test('closing is checked again right before acting', async () => {
  let enabled = true;
  const { windows, desk } = setup([win(NOTEPAD)], { isClosingEnabled: () => enabled });
  const apps = await windows.list();
  enabled = false;
  const result = await windows.run('close', idOf(apps), () => true);
  assert.equal(result.code, 'closing_off');
  assert.ok(desk.calls.every((call) => call.mode === 'list'));

  // Switched off while the list was being read: the first check passes, the second does not.
  let checks = 0;
  const racing = setup([win(NOTEPAD)], { isClosingEnabled: () => checks++ === 0 });
  const result2 = await racing.windows.run('force_close', opaqueAppId(NOTEPAD), () => true);
  assert.equal(result2.code, 'closing_off');
  assert.ok(racing.desk.calls.every((call) => call.mode === 'list'));
});

test('an excluded program is refused even when its id was remembered', async () => {
  const { windows, desk } = setup([win(NOTEPAD)]);
  await windows.list();
  const system = 'C:\\Windows\\System32\\svchost.exe';
  desk.rows = [win(system)];
  const result = await windows.run('force_close', opaqueAppId(system), () => true);
  assert.equal(result.code, 'not_running');
  assert.ok(desk.calls.every((call) => call.mode === 'list'));
});

test('at most 3 actions wait in total, the next one is turned away at once', async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const { windows } = setup([], {
    runScript: async (request) => {
      if (request.mode === 'focus') await gate;
      return request.mode === 'list'
        ? JSON.stringify({ windows: [win(NOTEPAD), win(WORD)], screens: [] })
        : JSON.stringify({ status: 'ok' });
    }
  });
  const id = opaqueAppId(NOTEPAD);
  const pending = Array.from({ length: MAX_PENDING_ACTIONS }, () =>
    windows.run('focus', id, () => true)
  );
  const extra = await windows.run('focus', id, () => true);
  assert.equal(extra.ok, false);
  assert.equal(extra.code, 'cooldown');
  assert.equal(extra.message, 'Please wait a moment and try again.');
  release();
  const results = await Promise.all(pending);
  assert.ok(results.every((result) => result.ok));
  // Room again once the queue has drained.
  assert.equal((await windows.run('focus', id, () => true)).ok, true);
});

test('the command line stays well under the Windows limit of 32767 characters', () => {
  const command = buildPowerShellCommand({ mode: 'close', exePath: 'C:\\x.exe' });
  const total = ['powershell.exe', ...command.args].join(' ').length;
  assert.ok(total < 30_000, String(total));
});

test('the script waits for the windows itself: 50 ms steps, 2000 ms for close, 1000 ms for force close', () => {
  assert.match(WINDOWS_SCRIPT, /IsWindow\(/);
  assert.match(WINDOWS_SCRIPT, /WaitStepMs = 50/);
  assert.match(WINDOWS_SCRIPT, /CloseWaitMs = 2000/);
  assert.match(WINDOWS_SCRIPT, /ForceWaitMs = 1000/);
  assert.match(WINDOWS_SCRIPT, /still_open/);
});

test('focus taps F24 for foreground rights and never presses the Alt key', () => {
  assert.match(WINDOWS_SCRIPT, /VK_F24 = 0x87/);
  assert.match(WINDOWS_SCRIPT, /keybd_event/);
  assert.doesNotMatch(WINDOWS_SCRIPT, /VK_MENU|0x12\b/);
});

// ------------------------------------------------------------------------------ move

const SCREEN = 'scr:0123456789abcdef';

test('protocol accepts a move with a valid screen and nothing else', () => {
  assert.deepEqual(
    parseClientMessage({
      type: 'running.action',
      payload: { action: 'move', id: 'run:ab', screenId: SCREEN }
    }),
    {
      ok: true,
      message: {
        type: 'running.action',
        payload: { action: 'move', id: 'run:ab', screenId: SCREEN }
      }
    }
  );
});

test('protocol rejects a move without a screen, with a bad screen or with extra keys', () => {
  const bad: Record<string, unknown>[] = [
    { type: 'running.action', payload: { action: 'move', id: 'run:ab' } },
    { type: 'running.action', payload: { action: 'move', id: 'run:ab', screenId: 'main' } },
    { type: 'running.action', payload: { action: 'move', id: 'run:ab', screenId: 5 } },
    {
      type: 'running.action',
      payload: { action: 'move', id: 'run:ab', screenId: SCREEN, layout: 'left' }
    },
    // The other actions never carry a screen.
    { type: 'running.action', payload: { action: 'focus', id: 'run:ab', screenId: SCREEN } },
    { type: 'running.action', payload: { action: 'close', id: 'run:ab', screenId: SCREEN } },
    { type: 'running.action', payload: { action: 'force_close', id: 'run:ab', screenId: SCREEN } }
  ];
  for (const message of bad) {
    assert.equal(parseClientMessage(message).ok, false, JSON.stringify(message));
  }
});

const moveSetup = (move: AppWindowsDeps['moveWindow'], overrides: Partial<AppWindowsDeps> = {}) =>
  setup([win(NOTEPAD), win(WORD)], { moveWindow: move, ...overrides });

test('a move goes to the PC with the program path and screen, and says Moved.', async () => {
  const seen: unknown[] = [];
  const { windows, logs } = moveSetup(async (exePath, screenId) => {
    seen.push([exePath, screenId]);
    return { ok: true };
  });
  const result = await windows.run('move', opaqueAppId(NOTEPAD), () => true, undefined, SCREEN);
  assert.deepEqual(result, { ok: true, message: 'Moved.' });
  assert.deepEqual(seen, [[NOTEPAD, SCREEN]]);
  assert.deepEqual(logs, [{ action: 'move', app: 'Notepad', ok: true }]);
});

test('moving needs no closing switch and has no cooldown after a close', async () => {
  const { windows } = moveSetup(async () => ({ ok: true }), { isClosingEnabled: () => false });
  const id = opaqueAppId(NOTEPAD);
  assert.equal((await windows.run('move', id, () => true, undefined, SCREEN)).ok, true);
  assert.equal((await windows.run('move', id, () => true, undefined, SCREEN)).ok, true);
});

test('each answer of the move maps to its code and message', async () => {
  const cases: [string, string, string][] = [
    ['moving_off', 'moving_off', 'Moving windows is off on your PC.'],
    ['no_window', 'not_running', 'That app is no longer open.'],
    ['fullscreen', 'fullscreen', 'Full-screen apps are left where they are.'],
    ['screen_missing', 'screen_missing', "That screen isn't connected any more."],
    ['blocked', 'blocked', "Windows doesn't let TapBridge move this app."],
    ['failed', 'failed', "TapBridge couldn't move it."]
  ];
  for (const [from, code, message] of cases) {
    const { windows } = moveSetup(async () => ({ ok: false, code: from as never }));
    const result = await windows.run('move', opaqueAppId(NOTEPAD), () => true, undefined, SCREEN);
    assert.deepEqual(result, { ok: false, code, message }, from);
  }
});

test('only a move that was tried goes to the activity log', async () => {
  for (const [code, logged] of [
    ['moving_off', false],
    ['screen_missing', false],
    ['no_window', false],
    ['fullscreen', true],
    ['blocked', true],
    ['failed', true]
  ] as const) {
    const { windows, logs } = moveSetup(async () => ({ ok: false, code }));
    await windows.run('move', opaqueAppId(NOTEPAD), () => true, undefined, SCREEN);
    assert.equal(logs.length, logged ? 1 : 0, code);
  }
});

test('a move for an app that is gone, a revoked phone or a throwing move changes nothing', async () => {
  let moves = 0;
  const { windows } = moveSetup(async () => {
    moves += 1;
    throw new Error('boom');
  });
  const gone = await windows.run('move', 'run:0000000000000000', () => true, undefined, SCREEN);
  assert.equal(gone.code, 'not_running');
  const revoked = await windows.run('move', opaqueAppId(NOTEPAD), () => false, undefined, SCREEN);
  assert.equal(revoked.ok, false);
  assert.equal(moves, 0);
  const thrown = await windows.run('move', opaqueAppId(NOTEPAD), () => true, undefined, SCREEN);
  assert.equal(thrown.code, 'failed');
});

test('the list is read again after a move, and a move without the module fails', async () => {
  const { windows, desk } = moveSetup(async () => ({ ok: true }));
  await windows.list();
  const before = desk.listRuns;
  await windows.run('move', opaqueAppId(NOTEPAD), () => true, undefined, SCREEN);
  await windows.list();
  assert.ok(desk.listRuns > before, 'a fresh list after the move');
  const none = setup([win(NOTEPAD)]);
  const result = await none.windows.run(
    'move',
    opaqueAppId(NOTEPAD),
    () => true,
    undefined,
    SCREEN
  );
  assert.equal(result.code, 'failed');
});

test('a move on another platform is refused, and the fourth pending move gets the busy answer', async () => {
  const other = moveSetup(async () => ({ ok: true }), { platform: 'darwin' });
  assert.equal(
    (await other.windows.run('move', opaqueAppId(NOTEPAD), () => true, undefined, SCREEN)).ok,
    false
  );
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const { windows } = moveSetup(async () => {
    await gate;
    return { ok: true };
  });
  const id = opaqueAppId(NOTEPAD);
  const pending = Array.from({ length: MAX_PENDING_ACTIONS }, () =>
    windows.run('move', id, () => true, undefined, SCREEN)
  );
  const extra = await windows.run('move', id, () => true, undefined, SCREEN);
  assert.equal(extra.code, 'cooldown');
  release();
  assert.ok((await Promise.all(pending)).every((result) => result.ok));
});
