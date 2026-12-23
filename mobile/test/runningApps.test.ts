import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLOSING_OFF_NOTICE,
  MAX_RUNNING_APPS,
  RUNNING_POLL_MS,
  UNREACHABLE_NOTICE,
  UPDATE_PC_NOTICE,
  buildRunningRows,
  cardSummary,
  closeSheetCopy,
  fallbackApps,
  firstLetter,
  markStillOpen,
  modalNotice,
  orderRunningApps,
  parseRunningApps,
  parseRunningResult,
  pruneStillOpen,
  resultNotice,
  rowStateText,
  runningActionMessage,
  runningListMessage,
  shouldPollRunning
} from '../src/services/runningApps';
import {
  INITIAL_CONTROLS_STATE,
  dropRunningState,
  reduceControlsMessage
} from '../src/services/controlsState';
import type { RunningApp } from '../src/types/ws';

const app = (id: string, over: Partial<RunningApp> = {}): RunningApp => ({
  id,
  name: id.toUpperCase(),
  state: 'open',
  windows: 1,
  ...over
});

test('row text says On top, Open, how many windows, Minimised, or that it is still open', () => {
  assert.equal(rowStateText(app('a', { state: 'front' }), false), 'On top');
  assert.equal(rowStateText(app('a', { state: 'front', windows: 3 }), false), 'On top');
  assert.equal(rowStateText(app('a'), false), 'Open');
  assert.equal(rowStateText(app('a', { windows: 2 }), false), 'Open · 2 windows');
  assert.equal(rowStateText(app('a', { state: 'minimised' }), false), 'Minimised');
  assert.equal(rowStateText(app('a', { state: 'front' }), true), 'Still open. Check your PC.');
});

test('the app in front is first and the rest keep their earlier order', () => {
  const first = orderRunningApps([app('a'), app('b'), app('c')], []);
  assert.deepEqual(
    first.apps.map((a) => a.id),
    ['a', 'b', 'c']
  );
  // c comes to the front; a and b keep their places.
  const second = orderRunningApps([app('c', { state: 'front' }), app('a'), app('b')], first.order);
  assert.deepEqual(
    second.apps.map((a) => a.id),
    ['c', 'a', 'b']
  );
  // b comes to the front next; the rest stay in the order they had.
  const third = orderRunningApps([app('b', { state: 'front' }), app('c'), app('a')], second.order);
  assert.deepEqual(
    third.apps.map((a) => a.id),
    ['b', 'a', 'c']
  );
});

test('a new app is added at the end and a closed app drops out of the order', () => {
  const first = orderRunningApps([app('a'), app('b')], []);
  const next = orderRunningApps([app('z'), app('a')], first.order);
  assert.deepEqual(
    next.apps.map((a) => a.id),
    ['a', 'z']
  );
  assert.deepEqual(next.order, ['a', 'z']);
});

test('still open marks are set by a still_open answer and clear when the app leaves the list', () => {
  let marks: string[] = [];
  marks = markStillOpen(marks, 'a');
  marks = markStillOpen(marks, 'a');
  marks = markStillOpen(marks, 'b');
  assert.deepEqual(marks, ['a', 'b']);
  assert.deepEqual(pruneStillOpen(marks, [app('a')]), ['a']);
  assert.deepEqual(pruneStillOpen(marks, []), []);
  const kept = ['a'];
  assert.equal(pruneStillOpen(kept, [app('a')]), kept);
});

test('the card summary names two apps, counts the rest, and invites a look when none are known', () => {
  assert.equal(cardSummary([], false), null);
  assert.equal(cardSummary([], true), "See what's open");
  assert.equal(cardSummary(['Word'], true), 'Word');
  assert.equal(cardSummary(['Word', 'Chrome'], false), 'Word · Chrome');
  assert.equal(cardSummary(['Word', 'Chrome', 'Spotify', 'Steam'], false), 'Word · Chrome +2');
});

test('the close sheet explains close and force close, and counts windows when there are several', () => {
  const one = closeSheetCopy(app('w', { name: 'Word' }));
  assert.equal(one.title, 'Close Word?');
  assert.equal(
    one.body,
    'Close lets Word ask you to save first. Force close ends it right away, and unsaved work is lost.'
  );
  const many = closeSheetCopy(app('w', { name: 'Word', windows: 2 }));
  assert.equal(many.body, `${one.body} This closes all 2 windows.`);
});

test('no manage means no new messages are built', () => {
  assert.equal(runningListMessage(null), null);
  assert.equal(runningActionMessage(null, 'focus', 'a'), null);
  assert.equal(runningActionMessage(null, 'close', 'a'), null);
  assert.deepEqual(runningListMessage({ close: false }), { type: 'running.list' });
  assert.deepEqual(runningActionMessage({ close: false }, 'focus', 'a'), {
    type: 'running.action',
    payload: { action: 'focus', id: 'a' }
  });
});

test('close and force close are never built while closing is off', () => {
  assert.equal(runningActionMessage({ close: false }, 'close', 'a'), null);
  assert.equal(runningActionMessage({ close: false }, 'force_close', 'a'), null);
  assert.deepEqual(runningActionMessage({ close: true }, 'force_close', 'a'), {
    type: 'running.action',
    payload: { action: 'force_close', id: 'a' }
  });
});

test('polling runs only while the pop-up is open, connected, in the foreground and managed', () => {
  const on = { open: true, connected: true, appActive: true, manage: { close: false } };
  assert.equal(shouldPollRunning(on), true);
  assert.equal(shouldPollRunning({ ...on, open: false }), false);
  assert.equal(shouldPollRunning({ ...on, connected: false }), false);
  assert.equal(shouldPollRunning({ ...on, appActive: false }), false);
  assert.equal(shouldPollRunning({ ...on, manage: null }), false);
  assert.equal(RUNNING_POLL_MS, 4000);
});

test('the notice depends on what the PC can do', () => {
  assert.equal(modalNotice(null), UPDATE_PC_NOTICE);
  assert.equal(
    UPDATE_PC_NOTICE,
    'Switching and closing apps needs the latest TapBridge on a Windows PC.'
  );
  assert.equal(modalNotice({ close: false }), CLOSING_OFF_NOTICE);
  assert.equal(
    CLOSING_OFF_NOTICE,
    'Closing apps is off. To use it, turn on "Close apps" in TapBridge Settings on your PC.'
  );
  assert.equal(modalNotice({ close: true }), null);
});

test('rows: X only when closing is on, a Force close pill after still open, and one app on top', () => {
  const apps = [app('a', { state: 'front' }), app('b'), app('c', { windows: 2 })];
  const on = buildRunningRows(apps, { close: true }, ['c']);
  assert.deepEqual(
    on.map((r) => [r.id, r.onTop, r.showClose, r.showForceClose, r.tone]),
    [
      ['a', true, true, false, 'front'],
      ['b', false, true, false, 'normal'],
      ['c', false, false, true, 'danger']
    ]
  );
  assert.equal(on[2].stateText, 'Still open. Check your PC.');
  const off = buildRunningRows(apps, { close: false }, []);
  assert.ok(off.every((r) => !r.showClose && !r.showForceClose));
  assert.match(on[0].label, /A, On top/);
});

test('without manage the launcher apps known to be running are shown without buttons', () => {
  const rows = fallbackApps([
    { id: 'x', name: 'Spotify' },
    { id: 'y', name: 'Chrome' }
  ]);
  assert.deepEqual(rows, [
    { id: 'x', appId: 'x', name: 'Spotify', state: 'open', windows: 1 },
    { id: 'y', appId: 'y', name: 'Chrome', state: 'open', windows: 1 }
  ]);
  const view = buildRunningRows(rows, null, []);
  assert.ok(view.every((r) => !r.showClose && !r.showForceClose && !r.canFocus));
});

test('a failed result shows its message in the pop-up, but still open is shown on the row', () => {
  assert.equal(
    resultNotice({ action: 'focus', id: 'a', ok: false, code: 'blocked', message: 'Kept back' }),
    'Kept back'
  );
  assert.equal(resultNotice({ action: 'focus', id: 'a', ok: true, message: 'Done' }), null);
  assert.equal(
    resultNotice({ action: 'close', id: 'a', ok: false, code: 'still_open', message: 'x' }),
    null
  );
  assert.equal(resultNotice(null), null);
});

test('apps from the PC are cleaned, capped and de-duplicated', () => {
  assert.deepEqual(parseRunningApps('nope'), []);
  const raw = [
    { id: 'a', name: 'A', state: 'front', windows: 2 },
    { id: 'a', name: 'dup', state: 'open', windows: 1 },
    { id: '', name: 'no id', state: 'open', windows: 1 },
    { id: 'b', name: 'B', state: 'weird', windows: 1 },
    { id: 'c', name: 'C', state: 'open', windows: -3 },
    null,
    5
  ];
  assert.deepEqual(parseRunningApps(raw), [
    { id: 'a', name: 'A', state: 'front', windows: 2 },
    { id: 'c', name: 'C', state: 'open', windows: 1 }
  ]);
  const many = Array.from({ length: 80 }, (_, i) => ({
    id: `i${i}`,
    name: `n${i}`,
    state: 'open',
    windows: 1
  }));
  assert.equal(parseRunningApps(many).length, MAX_RUNNING_APPS);
  assert.deepEqual(
    parseRunningApps([
      { id: 'a', name: 'A', state: 'front', windows: 1 },
      { id: 'b', name: 'B', state: 'front', windows: 1 }
    ]).map((a) => a.state),
    ['front', 'open']
  );
});

test('a result from the PC is checked', () => {
  assert.equal(parseRunningResult({ action: 'kill', id: 'a', ok: true, message: '' }), null);
  assert.equal(parseRunningResult({ action: 'close', id: 'a', ok: 'yes', message: '' }), null);
  assert.deepEqual(
    parseRunningResult({ action: 'close', id: 'a', ok: false, code: 'cooldown', message: 'Wait' }),
    { action: 'close', id: 'a', ok: false, code: 'cooldown', message: 'Wait' }
  );
  assert.equal(
    parseRunningResult({ action: 'close', id: 'a', ok: false, code: 'bogus', message: 'x' })?.code,
    undefined
  );
});

test('icons: the first letter of the name goes on a tile', () => {
  assert.equal(firstLetter('word'), 'W');
  assert.equal(firstLetter('  Édit'), 'É');
  assert.equal(firstLetter(''), '?');
});

test('controls state: manage from running, the app list, results and errors', () => {
  let state = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'running',
    payload: { ids: ['a'], manage: { close: false } }
  });
  assert.deepEqual(state.runningManage, { close: false });
  state = reduceControlsMessage(state, {
    type: 'running.apps',
    payload: { apps: [app('a')], close: true }
  });
  assert.deepEqual(state.runningApps, [app('a')]);
  assert.deepEqual(state.runningManage, { close: true });
  state = reduceControlsMessage(state, {
    type: 'running.result',
    payload: { action: 'focus', id: 'a', ok: false, code: 'blocked', message: 'Kept back' }
  });
  assert.equal(state.runningResult?.code, 'blocked');
  state = reduceControlsMessage(state, {
    type: 'error',
    payload: { code: 'running_failed', message: 'Could not read' }
  });
  assert.equal(state.runningError, 'Could not read');
  state = reduceControlsMessage(state, {
    type: 'running.apps',
    payload: { apps: [], close: true }
  });
  assert.equal(state.runningError, null);
});

test('an older PC that sends no manage clears it, and a dropped connection forgets everything', () => {
  const managed = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'running',
    payload: { ids: [], manage: { close: true } }
  });
  assert.deepEqual(
    reduceControlsMessage(managed, { type: 'running', payload: { ids: [] } }).runningManage,
    null
  );
  const dropped = dropRunningState({
    ...managed,
    runningApps: [app('a')],
    runningResult: { action: 'focus', id: 'a', ok: true, message: 'x' },
    runningError: 'x'
  });
  assert.equal(dropped.runningManage, null);
  assert.equal(dropped.runningApps, null);
  assert.equal(dropped.runningResult, null);
  assert.equal(dropped.runningError, null);
});

test('the icon is looked up by appId, never by the program id', () => {
  const rows = buildRunningRows(
    [app('run:0123456789abcdef', { appId: 'word-id' }), app('run:fedcba9876543210')],
    { close: true },
    []
  );
  assert.equal(rows[0].id, 'run:0123456789abcdef');
  assert.equal(rows[0].iconId, 'word-id');
  // Without a matching app in the PC's list the row has no icon to look up.
  assert.equal(rows[1].iconId, 'run:fedcba9876543210');
});

test('appId is kept when it is a short text and dropped otherwise', () => {
  const parsed = parseRunningApps([
    { id: 'a', appId: 'word-id', name: 'A', state: 'open', windows: 1 },
    { id: 'b', appId: 42, name: 'B', state: 'open', windows: 1 },
    { id: 'c', appId: 'x'.repeat(129), name: 'C', state: 'open', windows: 1 }
  ]);
  assert.deepEqual(parsed, [
    { id: 'a', appId: 'word-id', name: 'A', state: 'open', windows: 1 },
    { id: 'b', name: 'B', state: 'open', windows: 1 },
    { id: 'c', name: 'C', state: 'open', windows: 1 }
  ]);
});

test('the unreachable notice tells the person to try again', () => {
  assert.equal(UNREACHABLE_NOTICE, "Couldn't reach your PC. Try again.");
});
