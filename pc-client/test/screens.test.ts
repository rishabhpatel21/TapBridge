import test from 'node:test';
import assert from 'node:assert/strict';
import { buildScreens, screenIdsOf, MAX_SCREENS, type MonitorRow } from '../src/screens';
import { createAppWindows } from '../src/appWindows';
import { parseClientMessage } from '../src/protocol';

const monitor = (extra: Partial<MonitorRow> = {}): MonitorRow => ({
  adapter: '\\\\.\\DISPLAY1',
  deviceId: 'MONITOR\\DEL4096\\{4d36e96e}\\0001',
  main: true,
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  ...extra
});

test('a screen id is a stable hash and never contains the device id or adapter name', () => {
  const row = monitor();
  const first = buildScreens([row]).screens[0];
  const again = buildScreens([{ ...row }]).screens[0];
  assert.match(first.id, /^scr:[0-9a-f]{16}$/);
  assert.equal(first.id, again.id);
  assert.ok(!JSON.stringify(first).toLowerCase().includes('del4096'));
  assert.ok(!JSON.stringify(first).toLowerCase().includes('display1'));
  // The id follows the lower-cased device id, so it survives a case change.
  const loud = buildScreens([monitor({ deviceId: row.deviceId.toUpperCase() })]).screens[0];
  assert.equal(loud.id, first.id);
});

test('an empty device id falls back to the adapter name', () => {
  const a = buildScreens([monitor({ deviceId: '', adapter: '\\\\.\\DISPLAY1' })]).screens[0];
  const b = buildScreens([monitor({ deviceId: '', adapter: '\\\\.\\DISPLAY2' })]).screens[0];
  assert.notEqual(a.id, b.id);
});

test('empty or equal device ids still give every screen its own id', () => {
  const empty = buildScreens([
    monitor({ deviceId: '', adapter: '\\\\.\\DISPLAY1' }),
    monitor({ deviceId: '', adapter: '\\\\.\\DISPLAY2', main: false, x: 1920 })
  ]).screens;
  assert.equal(new Set(empty.map((s) => s.id)).size, 2);
  const same = buildScreens([
    monitor({ deviceId: 'SAME', adapter: '\\\\.\\DISPLAY1' }),
    monitor({ deviceId: 'same', adapter: '\\\\.\\DISPLAY2', main: false, x: 1920 })
  ]).screens;
  assert.equal(new Set(same.map((s) => s.id)).size, 2);
  const identical = buildScreens([
    monitor({ deviceId: 'SAME', adapter: 'A' }),
    monitor({ deviceId: 'SAME', adapter: 'A', main: false, x: 1920 })
  ]).screens;
  assert.equal(new Set(identical.map((s) => s.id)).size, 2);
});

test('the main screen is number 1 and the others follow by x, then y', () => {
  const { screens } = buildScreens([
    monitor({ deviceId: 'c', main: false, x: 1920, y: 500 }),
    monitor({ deviceId: 'b', main: false, x: -1920, y: 0 }),
    monitor({ deviceId: 'a', main: true, x: 0, y: 0 }),
    monitor({ deviceId: 'd', main: false, x: 1920, y: 0 })
  ]);
  assert.deepEqual(
    screens.map((s) => [s.number, s.main, s.x, s.y]),
    [
      [1, true, 0, 0],
      [2, false, -1920, 0],
      [3, false, 1920, 0],
      [4, false, 1920, 500]
    ]
  );
});

test('there is always exactly one main screen', () => {
  const none = buildScreens([
    monitor({ deviceId: 'a', main: false, x: 1920 }),
    monitor({ deviceId: 'b', main: false, x: 0 })
  ]).screens;
  assert.equal(none.filter((s) => s.main).length, 1);
  assert.equal(none[0].x, 0);
  const many = buildScreens([
    monitor({ deviceId: 'a', main: true }),
    monitor({ deviceId: 'b', main: true, x: 1920 })
  ]).screens;
  assert.equal(many.filter((s) => s.main).length, 1);
  assert.equal(many[0].number, 1);
});

test('at most 8 screens are kept, and the main one is among them', () => {
  const rows = Array.from({ length: 12 }, (_, i) =>
    monitor({ deviceId: `m${i}`, main: i === 11, x: i * 100 })
  );
  const { screens } = buildScreens(rows);
  assert.equal(screens.length, MAX_SCREENS);
  assert.equal(screens[0].main, true);
  assert.deepEqual(
    screens.map((s) => s.number),
    [1, 2, 3, 4, 5, 6, 7, 8]
  );
});

test('negative positions are fine', () => {
  const { screens } = buildScreens([monitor({ x: -2560, y: -400, main: true })]);
  assert.equal(screens[0].x, -2560);
  assert.equal(screens[0].y, -400);
});

test('malformed rows are dropped and the rest are kept', () => {
  const { screens } = buildScreens([
    null,
    'text',
    monitor({ width: 0 }),
    monitor({ height: -5 }),
    { ...monitor(), x: 'left' },
    { ...monitor(), width: 1.5 },
    { ...monitor(), main: 'yes' },
    { ...monitor(), x: 9_999_999 },
    monitor({ deviceId: 'ok', main: true })
  ]);
  assert.equal(screens.length, 1);
  assert.equal(screens[0].width, 1920);
  assert.deepEqual(buildScreens('nope').screens, []);
  assert.deepEqual(buildScreens(undefined).screens, []);
  assert.deepEqual(buildScreens([]).screens, []);
});

test('windows map to screens by monitor index, topmost first and without repeats', () => {
  const list = buildScreens([
    monitor({ deviceId: 'a', main: true }),
    monitor({ deviceId: 'b', main: false, x: 1920 })
  ]);
  const ids = list.screens.map((s) => s.id);
  assert.deepEqual(screenIdsOf([1, 0, 1, -1, 7], list.idByMonitor), [ids[1], ids[0]]);
  assert.deepEqual(screenIdsOf([-1], list.idByMonitor), []);
});

const WORD = 'C:\\Program Files\\Microsoft Office\\root\\Office16\\WINWORD.EXE';
const win = (monitorIndex: number, extra: Record<string, unknown> = {}) => ({
  exe: WORD,
  pid: 5,
  desc: 'Microsoft Word',
  iconic: false,
  front: false,
  monitor: monitorIndex,
  ...extra
});

const windowsWith = (output: unknown) =>
  createAppWindows({
    platform: 'win32',
    runScript: async () => JSON.stringify(output),
    self: { execPath: 'C:\\node.exe', pid: 1, parentPid: 2 }
  });

test('an app with windows on two screens lists both, in z-order', async () => {
  const screens = [
    monitor({ deviceId: 'a', main: true }),
    monitor({ deviceId: 'b', main: false, x: 1920 })
  ];
  const snapshot = await windowsWith({ windows: [win(1), win(0), win(1)], screens }).snapshot();
  assert.equal(snapshot.apps.length, 1);
  assert.equal(snapshot.apps[0].windows, 3);
  assert.deepEqual(snapshot.apps[0].screenIds, [snapshot.screens[1].id, snapshot.screens[0].id]);
});

test('malformed screens never cost the app list', async () => {
  for (const screens of ['broken', null, [{ nonsense: true }], undefined]) {
    const snapshot = await windowsWith({ windows: [win(0)], screens }).snapshot();
    assert.equal(snapshot.apps.length, 1);
    assert.equal(snapshot.screens.length, 0);
    assert.equal(snapshot.apps[0].screenIds, undefined);
  }
});

test('a window without a known monitor has no screen', async () => {
  const snapshot = await windowsWith({
    windows: [win(-1), win(9), win(0, { monitor: 'x' })],
    screens: [monitor()]
  }).snapshot();
  assert.equal(snapshot.apps[0].screenIds, undefined);
});

test('list() still returns just the apps, and the screens carry no hardware names', async () => {
  const windows = windowsWith({ windows: [win(0)], screens: [monitor()] });
  const apps = await windows.list();
  assert.equal(apps.length, 1);
  const text = JSON.stringify(await windows.snapshot());
  assert.ok(!/DEL4096|DISPLAY1|Program Files/i.test(text));
});

test('screens.identify is a payload-free message like running.list', () => {
  const ok = parseClientMessage({ type: 'screens.identify' });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.message, { type: 'screens.identify' });
});
