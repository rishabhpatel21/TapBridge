import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import {
  MAX_PLACEMENTS,
  PLACE_MESSAGES,
  chooseScreen,
  createWindowPlacement,
  storePackagePattern,
  type HelperWindow,
  type MoveAnswer,
  type MoveCommand,
  type PlacementHelper
} from '../src/windowPlacement';
import { createProcessHelper } from '../src/placementHelper';
import { buildScreens } from '../src/screens';
import type { LaunchResult, ResolvedLauncher } from '../src/launcher';
import type { PlaceRequest } from '../src/placementTypes';

const RAW_SCREENS = [
  {
    adapter: '\\\\.\\DISPLAY1',
    deviceId: 'MON\\AAA',
    main: true,
    x: 0,
    y: 0,
    width: 1920,
    height: 1080
  },
  {
    adapter: '\\\\.\\DISPLAY2',
    deviceId: 'MON\\BBB',
    main: false,
    x: 1920,
    y: 0,
    width: 1920,
    height: 1080
  }
];
const SCREENS = buildScreens(RAW_SCREENS).screens;
const MAIN_ID = SCREENS[0].id;
const SECOND_ID = SCREENS[1].id;

const app = (command: string, name = 'Foo'): ResolvedLauncher => ({
  kind: 'app',
  id: 'foo',
  name,
  command,
  args: [],
  source: 'config'
});

const win = (n: number, exe: string, extra: Partial<HelperWindow> = {}): HelperWindow => ({
  n,
  exe,
  started: 0,
  iconic: false,
  front: false,
  sizable: true,
  monitor: 0,
  ...extra
});

type Scheduled = HelperWindow & { at: number; until?: number };

const setup = (
  options: {
    base?: HelperWindow[];
    scheduled?: Scheduled[];
    moveAnswer?: (command: MoveCommand) => MoveAnswer;
    enabled?: () => boolean;
    browser?: string | null;
    readyTimeoutMs?: number;
    createHelperError?: boolean;
    readyNever?: boolean;
    listFails?: boolean;
    platform?: NodeJS.Platform;
    onMove?: (command: MoveCommand) => Promise<void>;
  } = {}
) => {
  let clock = 0;
  const moves: MoveCommand[] = [];
  const counters = { created: 0, closed: 0, lists: 0 };
  let dead = false;
  const helper: PlacementHelper = {
    alive: () => !dead,
    ready: () =>
      options.readyNever
        ? new Promise<void>(() => undefined)
        : options.createHelperError
          ? Promise.reject(new Error('no helper'))
          : Promise.resolve(),
    list: async () => {
      counters.lists += 1;
      if (options.listFails) throw new Error('dead');
      const windows = [
        ...(options.base ?? []),
        ...(options.scheduled ?? []).filter(
          (item) => clock >= item.at && (item.until === undefined || clock < item.until)
        )
      ].map(({ ...row }) => {
        delete (row as Partial<Scheduled>).at;
        delete (row as Partial<Scheduled>).until;
        return row as HelperWindow;
      });
      return { windows, screens: RAW_SCREENS };
    },
    move: async (command) => {
      if (!command.dry) moves.push(command);
      await options.onMove?.(command);
      return options.moveAnswer?.(command) ?? { status: 'ok', aligned: true };
    },
    close: () => {
      counters.closed += 1;
    }
  };
  const placement = createWindowPlacement({
    createHelper: () => {
      counters.created += 1;
      dead = false;
      return helper;
    },
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
      await Promise.resolve();
    },
    platform: options.platform ?? 'win32',
    isMovingEnabled: options.enabled ?? (() => true),
    defaultBrowserPath: async () => (options.browser === undefined ? null : options.browser),
    selfPath: 'C:\\TapBridge\\node.exe',
    readyTimeoutMs: options.readyTimeoutMs ?? 50,
    idleMs: 15
  });
  const launches: ResolvedLauncher[] = [];
  const go = (
    launcher: ResolvedLauncher,
    place: PlaceRequest,
    isAllowed: () => boolean = () => true,
    owner?: string
  ) =>
    placement.run({
      launcher,
      place,
      isAllowed,
      owner,
      execute: async (): Promise<LaunchResult> => {
        launches.push(launcher);
        return { status: 'accepted', message: 'Launch accepted' };
      }
    });
  return {
    placement,
    moves,
    counters,
    launches,
    go,
    clock: () => clock,
    setClock: (v: number) => (clock = v),
    killHelper: () => {
      dead = true;
    }
  };
};

const LEFT: PlaceRequest = { screenId: SECOND_ID, layout: 'left' };

test('a new window with the launched program path is moved to the chosen screen', async () => {
  const env = setup({ scheduled: [{ ...win(5, 'C:\\Apps\\Foo.exe'), at: 600 }] });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  assert.equal((await run.launched).status, 'accepted');
  assert.deepEqual(await run.placed, { ok: true, message: PLACE_MESSAGES.moved });
  assert.deepEqual(env.moves, [
    { window: 5, monitor: 1, adapter: '\\\\.\\DISPLAY2', layout: 'left' }
  ]);
});

test('a window not in the first list that matches by name is moved', async () => {
  const env = setup({
    base: [win(1, 'C:\\Other\\other.exe')],
    scheduled: [{ ...win(2, 'C:\\Elsewhere\\foo.exe'), at: 300 }]
  });
  const run = env.go(app('Foo.lnk'), { screenId: MAIN_ID, layout: 'full' });
  assert.equal((await run.placed)?.ok, true);
  assert.equal(env.moves.length, 1);
  assert.equal(env.moves[0].window, 2);
  assert.equal(env.moves[0].monitor, 0);
});

test('an app that was already open has its front window moved when no new one shows', async () => {
  const env = setup({
    base: [win(3, 'C:\\Apps\\foo.exe', { front: true }), win(4, 'C:\\Apps\\foo.exe')]
  });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  assert.equal((await run.placed)?.ok, true);
  assert.deepEqual(
    env.moves.map((move) => move.window),
    [3]
  );
  assert.ok(env.clock() >= 3_000, 'it waited for a new window first');
});

test('a late window is still found within the eight seconds', async () => {
  const env = setup({ scheduled: [{ ...win(9, 'C:\\Apps\\foo.exe'), at: 6_500 }] });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  assert.equal((await run.placed)?.ok, true);
  assert.equal(env.moves[0].window, 9);
});

test('no window in eight seconds is no_window and the launch is still reported', async () => {
  const env = setup();
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  assert.equal((await run.launched).status, 'accepted');
  assert.deepEqual(await run.placed, {
    ok: false,
    code: 'no_window',
    message: PLACE_MESSAGES.no_window
  });
  assert.equal(env.moves.length, 0);
});

test('an unknown screen goes to the main screen and says screen_missing with ok true', async () => {
  const env = setup({ scheduled: [{ ...win(5, 'C:\\Apps\\foo.exe'), at: 300 }] });
  const run = env.go(app('C:\\Apps\\foo.exe'), {
    screenId: 'scr:ffffffffffffffff',
    layout: 'keep'
  });
  assert.deepEqual(await run.placed, {
    ok: true,
    code: 'screen_missing',
    message: PLACE_MESSAGES.screen_missing
  });
  assert.equal(env.moves[0].monitor, 0);
});

test('with the switch off the app opens, moving_off comes back and no helper starts', async () => {
  const env = setup({ enabled: () => false });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  assert.equal((await run.launched).status, 'accepted');
  assert.deepEqual(await run.placed, {
    ok: false,
    code: 'moving_off',
    message: 'Moving windows is off on your PC.'
  });
  assert.equal(env.launches.length, 1);
  assert.equal(env.counters.created, 0);
});

test('a phone that is revoked while the placement waits moves nothing and gets no answer', async () => {
  let allowed = true;
  const env = setup({ scheduled: [{ ...win(5, 'C:\\Apps\\foo.exe'), at: 1_000 }] });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT, () => allowed);
  allowed = false;
  assert.equal(await run.placed, null);
  assert.equal(env.moves.length, 0);
});

test('turning the switch off while waiting moves nothing and says moving_off', async () => {
  let enabled = true;
  const env = setup({
    enabled: () => enabled,
    scheduled: [{ ...win(5, 'C:\\Apps\\foo.exe'), at: 1_000 }]
  });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  enabled = false;
  assert.equal((await run.placed)?.code, 'moving_off');
  assert.equal(env.moves.length, 0);
});

test('two placements never take the same new window', async () => {
  const env = setup({ scheduled: [{ ...win(5, 'C:\\Apps\\foo.exe'), at: 300 }] });
  const first = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  const second = env.go(app('C:\\Apps\\foo.exe'), { screenId: MAIN_ID, layout: 'right' });
  const results = await Promise.all([first.placed, second.placed]);
  assert.equal(env.moves.length, 1);
  assert.equal(results.filter((result) => result?.ok).length, 1);
  assert.equal(results.filter((result) => result?.code === 'no_window').length, 1);
});

test('two placements with two new windows each get their own', async () => {
  const env = setup({
    scheduled: [
      { ...win(5, 'C:\\Apps\\foo.exe'), at: 300 },
      { ...win(6, 'C:\\Apps\\foo.exe'), at: 300 }
    ]
  });
  const first = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  const second = env.go(app('C:\\Apps\\foo.exe'), { screenId: MAIN_ID, layout: 'right' });
  await Promise.all([first.placed, second.placed]);
  assert.deepEqual(env.moves.map((move) => move.window).sort(), [5, 6]);
});

test('at most twelve placements run at once and the rest fail but still launch', async () => {
  const env = setup();
  const runs = Array.from({ length: MAX_PLACEMENTS + 1 }, () =>
    env.go(app('C:\\Apps\\foo.exe'), LEFT)
  );
  const results = await Promise.all(runs.map((run) => run.placed));
  assert.equal(results[MAX_PLACEMENTS]?.code, 'failed');
  assert.equal(env.launches.length, MAX_PLACEMENTS + 1);
});

test('a helper that fails to start never blocks or fails the launch', async () => {
  const env = setup({ createHelperError: true });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  assert.equal((await run.launched).status, 'accepted');
  assert.equal((await run.placed)?.code, 'failed');
  assert.equal(env.launches.length, 1);
});

test('a silent helper is given up on and the app opens anyway', async () => {
  const env = setup({ readyNever: true, readyTimeoutMs: 20 });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  assert.equal((await run.launched).status, 'accepted');
  assert.equal((await run.placed)?.code, 'failed');
});

test('a helper whose list fails still launches the app', async () => {
  const env = setup({ listFails: true });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  assert.equal((await run.launched).status, 'accepted');
  assert.equal((await run.placed)?.code, 'failed');
});

test('a launch that fails reports no place result', async () => {
  const env = setup();
  const run = env.placement.run({
    launcher: app('C:\\Apps\\foo.exe'),
    place: LEFT,
    isAllowed: () => true,
    execute: async () => ({ status: 'failed', message: 'nope' })
  });
  assert.equal((await run.launched).status, 'failed');
  assert.equal(await run.placed, null);
});

test('full screen, access denied and a vanished window map to their codes', async () => {
  for (const [status, code] of [
    ['fullscreen', 'fullscreen'],
    ['denied', 'blocked'],
    ['no_window', 'no_window'],
    ['failed', 'failed']
  ] as const) {
    const env = setup({
      scheduled: [{ ...win(5, 'C:\\Apps\\foo.exe'), at: 100 }],
      moveAnswer: () => ({ status, aligned: false })
    });
    const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
    assert.equal((await run.placed)?.code, code, status);
  }
});

test('an app that moves itself back is moved again, at most twice', async () => {
  const env = setup({
    scheduled: [{ ...win(5, 'C:\\Apps\\foo.exe'), at: 100 }],
    moveAnswer: () => ({ status: 'ok', aligned: false })
  });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  assert.equal((await run.placed)?.ok, true);
  assert.equal(env.moves.length, 3);
});

test('a window that stays where it was put is moved only once', async () => {
  const env = setup({ scheduled: [{ ...win(5, 'C:\\Apps\\foo.exe'), at: 100 }] });
  await env.go(app('C:\\Apps\\foo.exe'), LEFT).placed;
  assert.equal(env.moves.length, 1);
});

test('a splash window that closes gives way to the real window, which is moved too', async () => {
  const env = setup({
    scheduled: [
      { ...win(5, 'C:\\Apps\\foo.exe'), at: 200, until: 1_500 },
      { ...win(6, 'C:\\Apps\\foo.exe'), at: 2_000 }
    ]
  });
  assert.equal((await env.go(app('C:\\Apps\\foo.exe'), LEFT).placed)?.ok, true);
  assert.deepEqual(
    env.moves.map((move) => move.window),
    [5, 6]
  );
});

test('a website moves the default browser window, not an unrelated app', async () => {
  const env = setup({
    browser: 'C:\\Browser\\brave.exe',
    base: [win(1, 'C:\\Browser\\brave.exe', { front: true }), win(2, 'C:\\Apps\\foo.exe')]
  });
  const run = env.go(
    { kind: 'website', id: 'w', name: 'Site', url: 'https://example.com/', source: 'config' },
    LEFT
  );
  assert.equal((await run.placed)?.ok, true);
  assert.deepEqual(
    env.moves.map((move) => move.window),
    [1]
  );
});

test('a single new window of a process started after the launch is taken when nothing else waits', async () => {
  const env = setup({
    scheduled: [{ ...win(8, 'C:\\Weird\\unrelated.exe', { started: 500 }), at: 400 }]
  });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  assert.equal((await run.placed)?.ok, true);
  assert.equal(env.moves[0].window, 8);
});

test('that fallback never fires while another placement waits', async () => {
  const env = setup({
    scheduled: [{ ...win(8, 'C:\\Weird\\unrelated.exe', { started: 500 }), at: 400 }]
  });
  const first = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  const second = env.go(app('C:\\Apps\\bar.exe', 'Bar'), LEFT);
  await Promise.all([first.placed, second.placed]);
  assert.equal(env.moves.length, 0);
});

test('programs on the exclusion list and the server itself are never moved', async () => {
  const env = setup({
    scheduled: [
      { ...win(1, 'C:\\Windows\\explorer.exe', { started: 500 }), at: 300 },
      { ...win(2, 'C:\\TapBridge\\node.exe', { started: 500 }), at: 300 },
      { ...win(3, 'C:\\Apps\\TapBridge.exe', { started: 500 }), at: 300 }
    ]
  });
  const run = env.go(app('C:\\Windows\\explorer.exe', 'explorer'), LEFT);
  assert.equal((await run.placed)?.code, 'no_window');
  assert.equal(env.moves.length, 0);
});

test('answers carry no window title, path or process detail', async () => {
  const env = setup({
    scheduled: [{ ...win(5, 'C:\\Users\\Secret Person\\Docs\\foo.exe'), at: 100 }],
    moveAnswer: () => ({ status: 'failed', aligned: false })
  });
  const run = env.go(app('C:\\Users\\Secret Person\\Docs\\foo.exe'), LEFT);
  const text = JSON.stringify(await run.placed) + JSON.stringify(await run.launched);
  assert.ok(!/secret|docs|foo\.exe/i.test(text), text);
  for (const message of Object.values(PLACE_MESSAGES)) assert.ok(!message.includes('\\'));
});

test('the helper ends after the idle time and restarts on demand', async () => {
  const env = setup({ scheduled: [{ ...win(5, 'C:\\Apps\\foo.exe'), at: 100 }] });
  await env.go(app('C:\\Apps\\foo.exe'), LEFT).placed;
  assert.equal(env.counters.closed, 0);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(env.counters.closed, 1);
  await env.go(app('C:\\Apps\\foo.exe'), LEFT).placed;
  assert.equal(env.counters.created, 2);
});

test('dispose ends the helper and stops pending placements without a move', async () => {
  const env = setup({ scheduled: [{ ...win(5, 'C:\\Apps\\foo.exe'), at: 1_000 }] });
  const run = env.go(app('C:\\Apps\\foo.exe'), LEFT);
  env.placement.dispose();
  await run.placed;
  assert.equal(env.moves.length, 0);
  assert.equal(env.counters.closed >= 1, true);
});

test('chooseScreen finds the raw monitor, falls back to main and fails without screens', () => {
  assert.deepEqual(chooseScreen(RAW_SCREENS, SECOND_ID), {
    monitor: 1,
    adapter: '\\\\.\\DISPLAY2',
    missing: false
  });
  assert.equal(chooseScreen(RAW_SCREENS, 'scr:0000000000000000')?.monitor, 0);
  assert.equal(chooseScreen(RAW_SCREENS, 'scr:0000000000000000')?.missing, true);
  assert.equal(chooseScreen([], SECOND_ID), null);
  assert.equal(chooseScreen('nope', SECOND_ID), null);
});

// ------------------------------------------------------------------ the real helper wrapper

const fakeChild = () => {
  const child = new EventEmitter() as EventEmitter & Record<string, unknown>;
  const stdout = new PassThrough();
  const stdin = new PassThrough();
  const written: string[] = [];
  stdin.on('data', (chunk) => written.push(String(chunk)));
  child.stdout = stdout;
  child.stdin = stdin;
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    child.emit('exit');
    return true;
  };
  return { child, stdout, stdin, written };
};

test('the process helper sends one JSON line per command and reads one back', async () => {
  const fake = fakeChild();
  const helper = createProcessHelper({ spawnFn: () => fake.child as never });
  fake.stdout.write('\uFEFF{"ready":true}\n');
  await helper.ready();
  const pending = helper.list();
  await new Promise((resolve) => setImmediate(resolve));
  const sent = JSON.parse(fake.written.join('').trim());
  assert.equal(sent.cmd, 'list');
  fake.stdout.write(`${JSON.stringify({ id: sent.id, windows: [], screens: [] })}\n`);
  assert.deepEqual(await pending, { windows: [], screens: [] });
  helper.close();
});

test('a helper that stays silent is killed and the waiting command fails', async () => {
  const fake = fakeChild();
  const helper = createProcessHelper({ spawnFn: () => fake.child as never, answerTimeoutMs: 20 });
  fake.stdout.write('{"ready":true}\n');
  await helper.ready();
  await assert.rejects(helper.list());
  assert.equal(fake.child.killed, true);
  await assert.rejects(helper.list());
});

test('a helper that exits before it is ready fails ready()', async () => {
  const fake = fakeChild();
  const helper = createProcessHelper({ spawnFn: () => fake.child as never });
  const ready = helper.ready();
  fake.child.emit('exit');
  await assert.rejects(ready);
});

test('a Store app launched by its family name is found in its package folder', async () => {
  const exe =
    'C:\\Program Files\\WindowsApps\\Microsoft.WindowsCalculator_11.2607.0.0_x64__8wekyb3d8bbwe\\CalculatorApp.exe';
  const pattern = storePackagePattern(
    'shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App'
  );
  assert.ok(pattern?.test(exe));
  assert.equal(pattern?.test(exe.replace('WindowsCalculator', 'WindowsCalendar')), false);
  assert.equal(pattern?.test(exe.replace('8wekyb3d8bbwe\\', 'other\\')), false);
  assert.equal(storePackagePattern('C:\\Apps\\foo.exe'), null);
  const env = setup({ scheduled: [{ ...win(4, exe, { started: 1 }), at: 300 }] });
  const run = env.go(
    app('shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App', 'Calculator'),
    LEFT
  );
  assert.equal((await run.placed)?.ok, true);
  assert.equal(env.moves[0].window, 4);
});

const FOO = 'C:\\Apps\\foo.exe';
const RIGHT: PlaceRequest = { screenId: MAIN_ID, layout: 'right' };

test('the same launch moves its own window again after a few seconds, another launch cannot', async () => {
  const env = setup({ scheduled: [{ ...win(5, FOO), at: 100 }] });
  const first = env.go(app(FOO), LEFT, () => true, 'dev1:scene-a');
  assert.equal((await first.placed)?.ok, true);
  env.setClock(env.clock() + 5_000);
  const again = env.go(app(FOO), RIGHT, () => true, 'dev1:scene-a');
  assert.equal((await again.placed)?.ok, true);
  assert.deepEqual(
    env.moves.map((move) => [move.window, move.layout]),
    [
      [5, 'left'],
      [5, 'right']
    ]
  );
  const other = env.go(app(FOO), LEFT, () => true, 'dev1:scene-b');
  assert.equal((await other.placed)?.code, 'no_window');
  assert.equal(env.moves.length, 2, 'the other launch moved nothing');
});

test('only the front-most window of the program is considered, and not when someone else has it', async () => {
  const env = setup({ base: [win(3, FOO, { front: true }), win(4, FOO)] });
  const a = env.go(app(FOO), LEFT, () => true, 'dev1:a');
  const b = env.go(app(FOO), RIGHT, () => true, 'dev1:b');
  const results = await Promise.all([a.placed, b.placed]);
  assert.deepEqual(results.map((result) => result?.code ?? 'ok').sort(), ['no_window', 'ok']);
  assert.deepEqual(
    env.moves.map((move) => move.window),
    [3],
    'the second window is never taken as a stand-in'
  );
});

test('a splash that is not sizable and closes after six seconds gives way to the main window', async () => {
  const env = setup({
    scheduled: [
      { ...win(5, FOO, { sizable: false }), at: 200, until: 6_000 },
      { ...win(6, FOO), at: 6_500 }
    ]
  });
  assert.equal((await env.go(app(FOO), LEFT).placed)?.ok, true);
  assert.deepEqual(
    env.moves.map((move) => move.window),
    [5, 6]
  );
});

test('a splash and the main window open together are both moved', async () => {
  const env = setup({
    scheduled: [
      { ...win(5, FOO, { sizable: false }), at: 200, until: 6_000 },
      { ...win(6, FOO), at: 2_000 }
    ]
  });
  assert.equal((await env.go(app(FOO), LEFT).placed)?.ok, true);
  assert.deepEqual(
    env.moves.map((move) => move.window),
    [5, 6]
  );
});

test('a small app whose window can never be resized ends with ok', async () => {
  const env = setup({ scheduled: [{ ...win(5, FOO, { sizable: false }), at: 100 }] });
  const result = await env.go(app(FOO), LEFT).placed;
  assert.equal(result?.ok, true);
  assert.equal(env.moves.length, 1);
  assert.ok(env.clock() >= 19_000 && env.clock() <= 21_000, `watched ${env.clock()} ms`);
});

test('a further window of a program that already has a sizable moved window is left alone', async () => {
  const env = setup({
    scheduled: [
      { ...win(5, FOO), at: 100 },
      { ...win(6, FOO), at: 1_000 }
    ]
  });
  assert.equal((await env.go(app(FOO), LEFT).placed)?.ok, true);
  assert.deepEqual(
    env.moves.map((move) => move.window),
    [5]
  );
  assert.ok(env.clock() < 6_000, 'the three second watch applies');
});

test('a helper that died during a placement is replaced by a new one for the next', async () => {
  const env = setup({ scheduled: [{ ...win(5, FOO), at: 100 }] });
  assert.equal((await env.go(app(FOO), LEFT, () => true, 'dev1:x').placed)?.ok, true);
  env.killHelper();
  assert.equal(env.counters.created, 1);
  const next = env.go(app(FOO), RIGHT, () => true, 'dev1:x');
  assert.equal((await next.placed)?.ok, true);
  assert.equal(env.counters.created, 2);
  assert.equal(env.counters.closed >= 1, true, 'the old helper was closed');
});

// ------------------------------------------------------------------------------ moveOpen

const OPEN = (exePath: string, screenId: string, isAllowed: () => boolean = () => true) => ({
  exePath,
  screenId,
  isAllowed
});

test('moveOpen moves only the front-most window of the program, keeping its state', async () => {
  const env = setup({
    base: [
      win(3, FOO),
      win(4, FOO, { front: true }),
      win(5, 'C:\\Apps\\other.exe', { front: true })
    ]
  });
  const result = await env.placement.moveOpen(OPEN('C:\\APPS\\Foo.exe', SECOND_ID));
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(env.moves, [
    { window: 4, monitor: 1, adapter: '\\\\.\\DISPLAY2', layout: 'same' }
  ]);
});

test('moveOpen takes the first window when none is in front, and none at all is no_window', async () => {
  const first = setup({ base: [win(3, FOO), win(4, FOO)] });
  await first.placement.moveOpen(OPEN(FOO, MAIN_ID));
  assert.equal(first.moves[0].window, 3);
  const none = setup({ base: [win(9, 'C:\\Apps\\other.exe')] });
  assert.deepEqual(await none.placement.moveOpen(OPEN(FOO, MAIN_ID)), {
    ok: false,
    code: 'no_window'
  });
  assert.equal(none.moves.length, 0);
});

test('an unknown screen moves nothing and is screen_missing, not a fallback to the main screen', async () => {
  const env = setup({ base: [win(3, FOO)] });
  assert.deepEqual(await env.placement.moveOpen(OPEN(FOO, 'scr:ffffffffffffffff')), {
    ok: false,
    code: 'screen_missing'
  });
  assert.equal(env.moves.length, 0);
});

test('with the switch off nothing starts and the answer is moving_off', async () => {
  const env = setup({ base: [win(3, FOO)], enabled: () => false });
  assert.deepEqual(await env.placement.moveOpen(OPEN(FOO, MAIN_ID)), {
    ok: false,
    code: 'moving_off'
  });
  assert.equal(env.counters.created, 0);
});

test('switching off while it waits, or revoking the phone, moves nothing', async () => {
  const flags = { enabled: true, allowed: true };
  const off = setup({ base: [win(3, FOO)], enabled: () => flags.enabled });
  const pendingOff = off.placement.moveOpen(OPEN(FOO, MAIN_ID, () => flags.allowed));
  flags.enabled = false;
  assert.deepEqual(await pendingOff, { ok: false, code: 'moving_off' });
  assert.equal(off.moves.length, 0);
  flags.enabled = true;
  const revoked = setup({ base: [win(3, FOO)] });
  const pendingRevoked = revoked.placement.moveOpen(OPEN(FOO, MAIN_ID, () => flags.allowed));
  flags.allowed = false;
  assert.equal((await pendingRevoked).ok, false);
  assert.equal(revoked.moves.length, 0);
});

test('full-screen, denied and a vanished window map to their codes', async () => {
  for (const [status, code] of [
    ['fullscreen', 'fullscreen'],
    ['denied', 'blocked'],
    ['no_window', 'no_window'],
    ['failed', 'failed']
  ] as const) {
    const env = setup({
      base: [win(3, FOO)],
      moveAnswer: () => ({ status, aligned: false })
    });
    assert.deepEqual(await env.placement.moveOpen(OPEN(FOO, MAIN_ID)), { ok: false, code }, status);
  }
});

test('a helper that cannot start, a dead list and another platform all fail without moving', async () => {
  const broken = setup({ createHelperError: true, base: [win(3, FOO)] });
  assert.equal((await broken.placement.moveOpen(OPEN(FOO, MAIN_ID))).code, 'failed');
  const dead = setup({ listFails: true });
  assert.equal((await dead.placement.moveOpen(OPEN(FOO, MAIN_ID))).code, 'failed');
  const mac = setup({ platform: 'darwin', base: [win(3, FOO)] });
  assert.equal((await mac.placement.moveOpen(OPEN(FOO, MAIN_ID))).ok, false);
  assert.equal(mac.counters.created, 0);
});

test('an app that always moves itself back is moved once more, then reported as failed', async () => {
  const env = setup({
    base: [win(3, FOO)],
    moveAnswer: () => ({ status: 'ok', aligned: false })
  });
  assert.deepEqual(await env.placement.moveOpen(OPEN(FOO, MAIN_ID)), {
    ok: false,
    code: 'failed'
  });
  assert.equal(env.moves.length, 2);
});

test('a window that is back in place after the second move counts as moved', async () => {
  let checks = 0;
  const env = setup({
    base: [win(3, FOO)],
    moveAnswer: (command) => {
      if (!command.dry) return { status: 'ok', aligned: true };
      checks += 1;
      return { status: 'ok', aligned: checks > 1 };
    }
  });
  assert.deepEqual(await env.placement.moveOpen(OPEN(FOO, MAIN_ID)), { ok: true });
  assert.equal(env.moves.length, 2);
});

test('a placement that is still watching lets go of a window moveOpen has taken', async () => {
  const holder: { env?: ReturnType<typeof setup> } = {};
  let interjected = false;
  const env = setup({
    scheduled: [{ ...win(5, FOO), at: 100 }],
    // Every check says "not there", so the placement would keep moving the window back.
    moveAnswer: () => ({ status: 'ok', aligned: false }),
    onMove: async (command) => {
      if (command.dry && !interjected) {
        interjected = true;
        await holder.env?.placement.moveOpen(OPEN(FOO, MAIN_ID));
      }
    }
  });
  holder.env = env;
  assert.equal((await env.go(app(FOO), LEFT).placed)?.ok, true);
  assert.deepEqual(
    env.moves.map((move) => move.layout),
    ['left', 'same', 'same'],
    'one placement move, then only the moves of moveOpen itself'
  );
});
