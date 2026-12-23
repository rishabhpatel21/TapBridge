import assert from 'node:assert/strict';
import test from 'node:test';
import {
  IDENTIFY_COOLDOWN_MS,
  IDENTIFY_WAIT_MS,
  MAP_NECK_HEIGHT,
  MAP_NECK_MIN_BOX_HEIGHT,
  MAP_NECK_WIDTH,
  MAP_STAND_GAP,
  MAP_STAND_HEIGHT,
  MAX_SCREENS,
  SCREEN_DRAW_FACTOR,
  appsOnScreen,
  appsText,
  buildScreenRows,
  fitScreens,
  identifyCooldown,
  identifyNotice,
  parseIdentifyResult,
  parseScreenIds,
  parseScreens,
  screenDetail,
  screenDrawing,
  screenSuffix,
  screenTitle,
  screensIdentifyMessage,
  screensInOrder,
  screensSubtitle,
  showScreensButton,
  sizeText,
  withAlpha
} from '../src/services/screens';
import {
  buildRunningRows,
  parseManage,
  parseRunningApps,
  rowStateText,
  runningListMessage
} from '../src/services/runningApps';
import {
  INITIAL_CONTROLS_STATE,
  dropRunningState,
  reduceControlsMessage
} from '../src/services/controlsState';
import type { RunningApp, Screen } from '../src/types/ws';

const screen = (id: string, extra: Partial<Screen> = {}): Screen => ({
  id,
  number: 1,
  main: true,
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  ...extra
});

const TWO: Screen[] = [
  screen('a'),
  screen('b', { number: 2, main: false, x: 1920, width: 2560, height: 1440 })
];

const app = (id: string, extra: Partial<RunningApp> = {}): RunningApp => ({
  id,
  name: id,
  state: 'open',
  windows: 1,
  ...extra
});

// ------------------------------------------------------------------------------- parsing

test('parseScreens keeps good screens by number and drops bad rows', () => {
  const parsed = parseScreens([
    TWO[1],
    TWO[0],
    null,
    'x',
    { ...TWO[0], id: '' },
    { ...TWO[0], id: 'c', number: 0 },
    { ...TWO[0], id: 'd', number: 9 },
    { ...TWO[0], id: 'e', width: 0 },
    { ...TWO[0], id: 'f', x: 1.5 },
    { ...TWO[0], id: 'g', main: 'yes' },
    { ...TWO[0], id: 'a', number: 5 },
    { ...TWO[0], id: 'h', number: 1 }
  ]);
  assert.deepEqual(
    parsed.map((s) => [s.id, s.number]),
    [
      ['a', 1],
      ['b', 2]
    ]
  );
  assert.deepEqual(parseScreens('x'), []);
  assert.deepEqual(parseScreens(undefined), []);
});

test('parseScreens keeps at most 8 screens, negative positions and one main screen', () => {
  const many = Array.from({ length: 12 }, (_, i) =>
    screen(`s${i}`, { number: (i % 8) + 1, x: -i * 10, y: -5, main: true })
  );
  const parsed = parseScreens(many);
  assert.ok(parsed.length <= MAX_SCREENS);
  assert.equal(parsed.filter((s) => s.main).length, 1);
  assert.ok(parsed.some((s) => s.x < 0));
});

test('screen ids of an app are kept, without repeats', () => {
  assert.deepEqual(parseScreenIds(['a', 'b', 'a', 5, '']), ['a', 'b']);
  assert.equal(parseScreenIds([]), null);
  assert.equal(parseScreenIds('a'), null);
  const apps = parseRunningApps([
    { id: 'x', name: 'X', state: 'open', windows: 1, screenIds: ['a', 'b'] },
    { id: 'y', name: 'Y', state: 'open', windows: 1 }
  ]);
  assert.deepEqual(apps[0].screenIds, ['a', 'b']);
  assert.equal(apps[1].screenIds, undefined);
});

test('screensInOrder is left to right, then top to bottom', () => {
  const ordered = screensInOrder([
    screen('r', { number: 3, x: 1920, y: 500, main: false }),
    screen('l', { number: 2, x: -1920, main: false }),
    screen('m'),
    screen('t', { number: 4, x: 1920, y: 0, main: false })
  ]);
  assert.deepEqual(
    ordered.map((s) => s.id),
    ['l', 'm', 't', 'r']
  );
});

test('sizeText uses the multiplication sign', () => {
  assert.equal(sizeText({ width: 1920, height: 1080 }), '1920 \u00d7 1080');
});

// --------------------------------------------------------------------------------- the map

const inside = (rects: ReturnType<typeof fitScreens>, w: number, h: number) =>
  rects.every(
    (r) =>
      r.left >= -1e-9 &&
      r.top >= -1e-9 &&
      r.left + r.width <= w + 1e-9 &&
      r.top + r.height <= h + 1e-9
  );

const overlaps = (a: ReturnType<typeof fitScreens>[number], b: typeof a) =>
  a.left < b.left + b.width - 1e-9 &&
  b.left < a.left + a.width - 1e-9 &&
  a.top < b.top + b.height - 1e-9 &&
  b.top < a.top + a.height - 1e-9;

const noOverlap = (rects: ReturnType<typeof fitScreens>) =>
  rects.every((a, i) => rects.every((b, j) => i === j || !overlaps(a, b)));

test('one screen fills the box as far as its proportions allow, centred', () => {
  const [rect] = fitScreens([screen('a')], 300, 200);
  assert.ok(Math.abs(rect.width / rect.height - 1920 / 1080) < 1e-9);
  assert.ok(Math.abs(rect.left + rect.width / 2 - 150) < 1e-9);
  assert.ok(Math.abs(rect.top + rect.height / 2 - 100) < 1e-9);
  assert.ok(Math.abs(rect.width - 300 * SCREEN_DRAW_FACTOR) < 1e-9);
});

test('two screens side by side keep their arrangement, proportions and a visible gap', () => {
  const rects = fitScreens(TWO, 320, 180);
  assert.ok(inside(rects, 320, 180));
  assert.ok(noOverlap(rects));
  assert.ok(rects[0].left < rects[1].left);
  for (const [i, s] of TWO.entries()) {
    assert.ok(Math.abs(rects[i].width / rects[i].height - s.width / s.height) < 1e-9);
  }
  // Heights keep their true ratio: 1440 against 1080.
  assert.ok(Math.abs(rects[1].height / rects[0].height - 1440 / 1080) < 1e-9);
  assert.ok(rects[1].left - (rects[0].left + rects[0].width) > 1);
});

test('three screens, one stacked above, stay inside and apart', () => {
  const three = [
    screen('main'),
    screen('right', { number: 2, main: false, x: 1920, y: 0 }),
    screen('top', { number: 3, main: false, x: 0, y: -1080 })
  ];
  const rects = fitScreens(three, 300, 212);
  assert.ok(inside(rects, 300, 212));
  assert.ok(noOverlap(rects));
  assert.ok(rects[2].top + rects[2].height < rects[0].top);
  assert.ok(Math.abs(rects[1].top - rects[0].top) < 1e-9);
});

test('very different sizes keep their relative size', () => {
  const mixed = [
    screen('big', { width: 3840, height: 2160 }),
    screen('small', { number: 2, main: false, x: 3840, y: 400, width: 1280, height: 720 }),
    screen('tall', { number: 3, main: false, x: -1080, y: -200, width: 1080, height: 1920 })
  ];
  const rects = fitScreens(mixed, 280, 140);
  assert.ok(inside(rects, 280, 140));
  assert.ok(noOverlap(rects));
  assert.ok(Math.abs(rects[0].width / rects[1].width - 3) < 1e-9);
  assert.ok(Math.abs(rects[2].height / rects[2].width - 1920 / 1080) < 1e-9);
});

test('eight screens in a row all fit', () => {
  const row = Array.from({ length: 8 }, (_, i) =>
    screen(`s${i}`, { number: i + 1, main: i === 0, x: i * 1920 })
  );
  const rects = fitScreens(row, 300, 100);
  assert.equal(rects.length, 8);
  assert.ok(inside(rects, 300, 100));
  assert.ok(noOverlap(rects));
});

test('an empty list or an empty box gives nothing', () => {
  assert.deepEqual(fitScreens([], 300, 100), []);
  assert.deepEqual(fitScreens(TWO, 0, 100), []);
  assert.deepEqual(fitScreens(TWO, 100, -1), []);
  assert.deepEqual(fitScreens(TWO, Number.NaN, 100), []);
});

test('withAlpha turns hex and rgb colours into rgba and leaves others alone', () => {
  assert.equal(withAlpha('#9b9a95', 0.4), 'rgba(155, 154, 149, 0.4)');
  assert.equal(withAlpha('rgba(1, 2, 3, 0.9)', 0.4), 'rgba(1, 2, 3, 0.4)');
  assert.equal(withAlpha('red', 0.4), 'red');
});

// ---------------------------------------------------------------------------------- texts

test('appsOnScreen finds the apps with a window there, and appsText names at most two', () => {
  const apps = [
    app('Chrome', { screenIds: ['a', 'b'] }),
    app('VS Code', { screenIds: ['a'] }),
    app('Slack', { screenIds: ['a'] }),
    app('Spotify', { screenIds: ['b'] }),
    app('Mystery')
  ];
  assert.deepEqual(
    appsOnScreen(apps, 'a').map((a) => a.id),
    ['Chrome', 'VS Code', 'Slack']
  );
  assert.deepEqual(appsOnScreen(null, 'a'), []);
  assert.equal(appsText(appsOnScreen(apps, 'a')), 'Chrome, VS Code +1');
  assert.equal(appsText(appsOnScreen(apps, 'b')), 'Chrome, Spotify');
  assert.equal(appsText([app('Solo')]), 'Solo');
  assert.equal(appsText([]), '');
});

test('titles, details and rows read like the design', () => {
  assert.equal(screenTitle(TWO[0]), 'Screen 1 \u00b7 Main');
  assert.equal(screenTitle(TWO[1]), 'Screen 2');
  const apps = [app('Chrome', { screenIds: ['b'] }), app('VS Code', { screenIds: ['b'] })];
  assert.equal(screenDetail(TWO[0], apps), '1920 \u00d7 1080');
  assert.equal(screenDetail(TWO[1], apps), '2560 \u00d7 1440 \u00b7 Chrome, VS Code');
  const rows = buildScreenRows([TWO[1], TWO[0]], apps);
  assert.deepEqual(
    rows.map((r) => r.title),
    ['Screen 1 \u00b7 Main', 'Screen 2']
  );
  assert.equal(rows[1].label, 'Screen 2, 2560 \u00d7 1440 \u00b7 Chrome, VS Code');
  assert.equal(screensSubtitle(3, 'Desk PC'), '3 screens on Desk PC');
  assert.equal(screensSubtitle(1, 'Desk PC'), '1 screen on Desk PC');
});

test('row text names the screen only when the PC has two or more', () => {
  const on = (state: RunningApp['state'], windows: number, id = 'a') =>
    app('X', { state, windows, screenIds: [id] });
  const three = [...TWO, screen('c', { number: 3, main: false, x: 4480 })];
  assert.equal(rowStateText(on('front', 1), false, TWO), 'On top \u00b7 Screen 1');
  assert.equal(rowStateText(on('open', 1, 'b'), false, TWO), 'Open \u00b7 Screen 2');
  assert.equal(
    rowStateText(on('open', 2, 'c'), false, three),
    'Open \u00b7 2 windows \u00b7 Screen 3'
  );
  assert.equal(rowStateText(on('minimised', 1), false, TWO), 'Minimised \u00b7 Screen 1');
  assert.equal(rowStateText(on('open', 1), true, TWO), 'Still open. Check your PC.');
  // One screen, no screens, an old PC, or an unknown screen id: unchanged.
  assert.equal(rowStateText(on('front', 1), false, [TWO[0]]), 'On top');
  assert.equal(rowStateText(on('open', 2), false), 'Open \u00b7 2 windows');
  assert.equal(rowStateText(app('X'), false, TWO), 'Open');
  assert.equal(rowStateText(on('open', 1, 'zzz'), false, TWO), 'Open');
  assert.equal(screenSuffix(on('open', 1, 'b'), TWO), ' \u00b7 Screen 2');
});

test('the app on two screens names the screen of its topmost window', () => {
  const both = app('X', { screenIds: ['b', 'a'] });
  assert.equal(rowStateText(both, false, TWO), 'Open \u00b7 Screen 2');
  const rows = buildRunningRows([both], { close: true, screens: true }, [], TWO);
  assert.equal(rows[0].stateText, 'Open \u00b7 Screen 2');
  assert.equal(rows[0].label, 'X, Open \u00b7 Screen 2');
});

// ------------------------------------------------------------------------------ identify

test('Identify is sent only to a PC that said it can list screens', () => {
  assert.deepEqual(screensIdentifyMessage({ close: false, screens: true }), {
    type: 'screens.identify'
  });
  assert.equal(screensIdentifyMessage({ close: true }), null);
  assert.equal(screensIdentifyMessage(null), null);
});

test('the screens button shows only with the PC saying so and two or more screens', () => {
  const manage = { close: false, screens: true as const };
  assert.equal(showScreensButton(manage, TWO), true);
  assert.equal(showScreensButton(manage, [TWO[0]]), false);
  assert.equal(showScreensButton(manage, []), false);
  assert.equal(showScreensButton({ close: false }, TWO), false);
  assert.equal(showScreensButton(null, TWO), false);
});

test('identify answers are parsed and only a failure is shown', () => {
  assert.deepEqual(parseIdentifyResult({ ok: false, message: 'Wait' }), {
    ok: false,
    message: 'Wait'
  });
  assert.equal(parseIdentifyResult({ ok: 'no', message: 'x' }), null);
  assert.equal(parseIdentifyResult(null), null);
  assert.equal(identifyNotice({ ok: false, message: 'Please wait.' }), 'Please wait.');
  assert.equal(identifyNotice({ ok: true, message: 'Look at your screens.' }), null);
  assert.equal(identifyNotice(null), null);
});

// ----------------------------------------------------------------- controls state traps

test('manage keeps the screens flag and an old PC never gets one', () => {
  assert.deepEqual(parseManage({ close: true, screens: true }), { close: true, screens: true });
  assert.deepEqual(parseManage({ close: true, screens: 'yes' }), { close: true });
  assert.deepEqual(parseManage({ close: true }), { close: true });
  assert.equal(runningListMessage({ close: true }) !== null, true);
  assert.equal(screensIdentifyMessage(parseManage({ close: true })), null);
});

test('running.apps keeps the screens flag the running message gave, and stores the screens', () => {
  let state = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'running',
    payload: { ids: [], manage: { close: false, screens: true } }
  });
  assert.deepEqual(state.runningManage, { close: false, screens: true });
  state = reduceControlsMessage(state, {
    type: 'running.apps',
    payload: { apps: [], close: true, screens: TWO }
  });
  assert.deepEqual(state.runningManage, { close: true, screens: true });
  assert.equal(state.runningScreens?.length, 2);
  // An answer without screens keeps the last ones and the flag.
  state = reduceControlsMessage(state, {
    type: 'running.apps',
    payload: { apps: [], close: true }
  });
  assert.deepEqual(state.runningManage, { close: true, screens: true });
  assert.equal(state.runningScreens?.length, 2);
});

test('an old PC app never gets a screens flag or screens', () => {
  let state = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'running',
    payload: { ids: [], manage: { close: true } }
  });
  state = reduceControlsMessage(state, {
    type: 'running.apps',
    payload: { apps: [], close: true }
  });
  assert.deepEqual(state.runningManage, { close: true });
  assert.equal(state.runningScreens, null);
});

test('the running comparison also looks at screens', () => {
  const first = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'running',
    payload: { ids: [], manage: { close: true } }
  });
  const same = reduceControlsMessage(first, {
    type: 'running',
    payload: { ids: [], manage: { close: true } }
  });
  assert.equal(same, first);
  const upgraded = reduceControlsMessage(first, {
    type: 'running',
    payload: { ids: [], manage: { close: true, screens: true } }
  });
  assert.notEqual(upgraded, first);
  assert.deepEqual(upgraded.runningManage, { close: true, screens: true });
});

test('screens that arrive without a manage flag still count as a PC that knows screens', () => {
  const state = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'running.apps',
    payload: { apps: [], close: false, screens: TWO }
  });
  assert.deepEqual(state.runningManage, { close: false, screens: true });
});

test('the identify answer is stored as a new object each time', () => {
  const first = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'screens.identify.result',
    payload: { ok: false, message: 'Wait' }
  });
  const second = reduceControlsMessage(first, {
    type: 'screens.identify.result',
    payload: { ok: false, message: 'Wait' }
  });
  assert.deepEqual(first.screensIdentifyResult, { ok: false, message: 'Wait' });
  assert.notEqual(second.screensIdentifyResult, first.screensIdentifyResult);
  const junk = reduceControlsMessage(first, {
    type: 'screens.identify.result',
    payload: { ok: 'x' } as never
  });
  assert.equal(junk, first);
});

test('disconnecting clears the screens and the identify answer like the running apps', () => {
  let state = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'running.apps',
    payload: { apps: [], close: true, screens: TWO }
  });
  state = reduceControlsMessage(state, {
    type: 'screens.identify.result',
    payload: { ok: true, message: 'Look at your screens.' }
  });
  const dropped = dropRunningState(state);
  assert.equal(dropped.runningScreens, null);
  assert.equal(dropped.screensIdentifyResult, null);
  assert.equal(dropped.runningManage, null);
  assert.equal(dropRunningState(dropped), dropped);
});

test('a good identify answer keeps the button off for 3 seconds, a failed one does not', () => {
  assert.equal(IDENTIFY_COOLDOWN_MS, 3_000);
  assert.ok(IDENTIFY_COOLDOWN_MS < IDENTIFY_WAIT_MS);
  assert.equal(identifyCooldown({ ok: true, message: 'Look at your screens.' }), true);
  assert.equal(identifyCooldown({ ok: false, message: 'Please wait.' }), false);
  assert.equal(identifyCooldown(null), false);
});

test('a tall screen gets a neck between the screen and its stand', () => {
  const minimum = MAP_NECK_MIN_BOX_HEIGHT + MAP_NECK_HEIGHT + MAP_STAND_HEIGHT;
  const tall = screenDrawing(minimum);
  assert.equal(tall.neck, true);
  assert.equal(tall.boxHeight, MAP_NECK_MIN_BOX_HEIGHT);
  assert.equal(MAP_NECK_WIDTH, 8);
  assert.equal(MAP_NECK_HEIGHT, 4);
  assert.equal(screenDrawing(minimum - 1).neck, false);
});

test('the whole drawing stays inside the rectangle of the screen', () => {
  for (let height = 1; height <= 200; height += 1) {
    const d = screenDrawing(height);
    const used =
      d.boxHeight +
      (d.neck ? MAP_NECK_HEIGHT : 0) +
      (d.stand ? MAP_STAND_HEIGHT + (d.neck ? 0 : MAP_STAND_GAP) : 0);
    assert.ok(used <= height, `height ${height} uses ${used}`);
    assert.ok(d.boxHeight >= 1);
  }
});
