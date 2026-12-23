import assert from 'node:assert/strict';
import test from 'node:test';
import type { ObsState } from '../src/services/obsState';
import {
  INITIAL_OBS_ASKS,
  INITIAL_OBS_UI,
  OBS_FIRST_ANSWER_WAIT_MS,
  OBS_MAX_RETRIES_PER_CONNECTION,
  OBS_NOTICE_MS,
  OBS_PENDING_TIMEOUT_MS,
  UNSUPPORTED_COPY,
  canTap,
  decideObsAsk,
  deriveObsView,
  describeObsReason,
  formatDuration,
  hasWaitedOutObsAsk,
  micOf,
  needsConfirm,
  obsUiReducer,
  resetObsAsks,
  runningMs,
  shouldCloseConfirm,
  shouldPollObs,
  shouldRefreshAfterError,
  streamConfirmCopy,
  unavailableIcon
} from '../src/services/obsPanel';

const state = (over: Partial<ObsState> = {}): ObsState => ({
  available: true,
  streaming: false,
  recording: false,
  currentScene: 'Gaming',
  scenes: ['Gaming', 'Talking'],
  inputs: [{ name: 'Mic', muted: false }],
  streamMs: null,
  recordMs: null,
  recordPaused: false,
  virtualCam: false,
  replayBuffer: false,
  micInput: 'Mic',
  ...over
});

test('only the stream toggle needs a confirmation, in both directions', () => {
  assert.equal(needsConfirm('stream.toggle', state()), true);
  assert.equal(needsConfirm('stream.toggle', state({ streaming: true })), true);
  assert.equal(needsConfirm('stream.toggle', null), true);
  for (const action of [
    'record.toggle',
    'replay.save',
    'virtualcam.toggle',
    'scene.set',
    'mic.toggle'
  ] as const) {
    assert.equal(needsConfirm(action, state()), false, action);
  }
});

test('the go live confirmation names the scene viewers will see', () => {
  assert.deepEqual(streamConfirmCopy(state()), {
    title: 'Go live?',
    body: 'OBS will start streaming now. Viewers will see your current scene: Gaming.',
    confirmLabel: 'Go live',
    tone: 'default'
  });
});

test('the go live confirmation leaves out an unknown scene', () => {
  for (const scene of [state({ currentScene: '' }), null]) {
    assert.equal(streamConfirmCopy(scene).body, 'OBS will start streaming now.');
  }
});

test('the end stream confirmation warns that viewers are disconnected', () => {
  assert.deepEqual(streamConfirmCopy(state({ streaming: true })), {
    title: 'End stream?',
    body: 'OBS will stop streaming now. Your viewers will be disconnected.',
    confirmLabel: 'End stream',
    tone: 'danger'
  });
});

test('each reason says what is wrong and where to fix it', () => {
  assert.deepEqual(describeObsReason('not_running'), {
    title: "OBS isn't running",
    body: 'Open OBS and turn on Tools > WebSocket Server Settings > Enable WebSocket server. Then enter its password in TapBridge on your PC.'
  });
  assert.deepEqual(describeObsReason('disabled'), {
    title: 'OBS control is off',
    body: 'Turn on Control OBS from phones in TapBridge Settings > OBS Studio on your PC.'
  });
  assert.deepEqual(describeObsReason('auth_failed'), {
    title: 'OBS refused the password',
    body: 'Update it in TapBridge Settings > OBS Studio on your PC.'
  });
});

test('a PC that cannot do OBS yet is told to update', () => {
  assert.deepEqual(UNSUPPORTED_COPY, {
    title: 'Update TapBridge on your PC',
    body: 'OBS controls need a newer version of the TapBridge app on your PC.'
  });
});

test('the unavailable card picks a picture that matches why', () => {
  assert.equal(unavailableIcon({ kind: 'unavailable', reason: 'not_running' }), 'plug');
  assert.equal(unavailableIcon({ kind: 'unavailable', reason: 'disabled' }), 'plug');
  assert.equal(unavailableIcon({ kind: 'unavailable', reason: 'auth_failed' }), 'lock');
  assert.equal(unavailableIcon({ kind: 'unsupported' }), 'monitor');
});

test('durations read as HH:MM:SS and are never negative', () => {
  assert.equal(formatDuration(0), '00:00:00');
  assert.equal(formatDuration(999), '00:00:00');
  assert.equal(formatDuration(61_000), '00:01:01');
  assert.equal(formatDuration(3_725_000), '01:02:05');
  assert.equal(formatDuration(100 * 3_600_000), '100:00:00');
  for (const bad of [-1, Number.NaN, Infinity, null, undefined]) {
    assert.equal(formatDuration(bad), '00:00:00', String(bad));
  }
});

test('a reported duration moves on with local time between polls', () => {
  const input = { reportedMs: 10_000, receivedAt: 1_000, active: true };
  assert.equal(runningMs({ ...input, now: 1_000 }), 10_000);
  assert.equal(runningMs({ ...input, now: 3_500 }), 12_500);
});

test('a duration never runs backwards, while stopped, paused or unknown', () => {
  const input = { reportedMs: 10_000, receivedAt: 5_000, active: true };
  assert.equal(runningMs({ ...input, now: 4_000 }), 10_000, 'clock went back');
  assert.equal(runningMs({ ...input, now: 9_000, active: false }), null);
  assert.equal(runningMs({ ...input, now: 9_000, paused: true }), 10_000);
  assert.equal(runningMs({ ...input, now: 9_000, reportedMs: null }), null);
  assert.equal(runningMs({ ...input, now: 9_000, reportedMs: -5 }), null);
});

test('the mic needs a named input that is in the list', () => {
  assert.deepEqual(micOf(state({ inputs: [{ name: 'Mic', muted: true }] })), {
    name: 'Mic',
    muted: true
  });
  assert.equal(micOf(state({ micInput: null })), null);
  assert.equal(micOf(state({ micInput: 'Gone' })), null);
});

test('polling needs the OBS side open, a connection, an active app and a first answer', () => {
  const ready = { connected: true, appActive: true, answered: true };
  assert.equal(shouldPollObs(ready), true);
  assert.equal(shouldPollObs({ ...ready, connected: false }), false);
  assert.equal(shouldPollObs({ ...ready, appActive: false }), false);
  assert.equal(shouldPollObs({ ...ready, answered: false }), false);
});

test('the view is loading, then unsupported if no usable answer comes in time', () => {
  assert.deepEqual(deriveObsView(null, false), { kind: 'loading' });
  assert.deepEqual(deriveObsView(null, true), { kind: 'unsupported' });
});

test('an unavailable answer is shown with its reason, defaulting to not running', () => {
  assert.deepEqual(deriveObsView(state({ available: false, reason: 'disabled' }), false), {
    kind: 'unavailable',
    reason: 'disabled'
  });
  assert.deepEqual(deriveObsView(state({ available: false }), false), {
    kind: 'unavailable',
    reason: 'not_running'
  });
  const live = state();
  assert.deepEqual(deriveObsView(live, true), { kind: 'live', state: live });
});

test('the stream sheet closes when the stream changes or the connection goes', () => {
  assert.equal(shouldCloseConfirm(false, state(), true), false);
  assert.equal(shouldCloseConfirm(true, state({ streaming: true }), true), false);
  assert.equal(shouldCloseConfirm(false, state({ streaming: true }), true), true);
  assert.equal(shouldCloseConfirm(true, state({ streaming: false }), true), true);
  assert.equal(shouldCloseConfirm(false, state(), false), true);
  assert.equal(shouldCloseConfirm(false, null, true), true);
  assert.equal(shouldCloseConfirm(false, state({ available: false }), true), true);
});

test('a tapped action is pending and further taps on it are ignored', () => {
  const tapped = obsUiReducer(INITIAL_OBS_UI, { type: 'tap', action: 'record.toggle', now: 1_000 });
  assert.equal(canTap(INITIAL_OBS_UI, 'record.toggle', 1_000), true);
  assert.equal(canTap(tapped, 'record.toggle', 2_000), false);
  assert.equal(canTap(tapped, 'stream.toggle', 2_000), true);
  const again = obsUiReducer(tapped, { type: 'tap', action: 'record.toggle', now: 2_000 });
  assert.equal(again, tapped);
});

test('a scene tap remembers which scene is switching', () => {
  const tapped = obsUiReducer(INITIAL_OBS_UI, {
    type: 'tap',
    action: 'scene.set',
    target: 'Talking',
    now: 1_000
  });
  assert.equal(tapped.pending['scene.set']?.target, 'Talking');
});

test('the PC confirming an action ends only that pending action', () => {
  let ui = obsUiReducer(INITIAL_OBS_UI, { type: 'tap', action: 'record.toggle', now: 0 });
  ui = obsUiReducer(ui, { type: 'tap', action: 'mic.toggle', target: 'Mic', now: 0 });
  ui = obsUiReducer(ui, { type: 'result', action: 'record.toggle', now: 100 });
  assert.equal(canTap(ui, 'record.toggle', 100), true);
  assert.equal(canTap(ui, 'mic.toggle', 100), false);
  assert.equal(ui.notice, null);
});

test('a confirmed replay shows a short notice', () => {
  const ui = obsUiReducer(INITIAL_OBS_UI, { type: 'result', action: 'replay.save', now: 1_000 });
  assert.deepEqual(ui.notice, { text: 'Replay saved', kind: 'info', until: 1_000 + OBS_NOTICE_MS });
});

test('an OBS error ends every pending action and shows as a notice', () => {
  let ui = obsUiReducer(INITIAL_OBS_UI, { type: 'tap', action: 'record.toggle', now: 0 });
  ui = obsUiReducer(ui, { type: 'tap', action: 'stream.toggle', now: 0 });
  ui = obsUiReducer(ui, { type: 'error', message: 'Please wait', now: 500 });
  assert.deepEqual(ui.pending, {});
  assert.deepEqual(ui.notice, { text: 'Please wait', kind: 'error', until: 500 + OBS_NOTICE_MS });
});

test('a disconnect clears the pending actions and the notice', () => {
  let ui = obsUiReducer(INITIAL_OBS_UI, { type: 'tap', action: 'record.toggle', now: 0 });
  ui = obsUiReducer(ui, { type: 'error', message: 'x', now: 0 });
  assert.deepEqual(obsUiReducer(ui, { type: 'disconnect' }), INITIAL_OBS_UI);
});

test('a pending action times out after 8 seconds', () => {
  const ui = obsUiReducer(INITIAL_OBS_UI, { type: 'tap', action: 'record.toggle', now: 1_000 });
  assert.equal(canTap(ui, 'record.toggle', 1_000 + OBS_PENDING_TIMEOUT_MS - 1), false);
  assert.equal(canTap(ui, 'record.toggle', 1_000 + OBS_PENDING_TIMEOUT_MS), true);
  assert.equal(obsUiReducer(ui, { type: 'tick', now: 1_000 + 1_000 }), ui, 'nothing expired');
  const late = obsUiReducer(ui, { type: 'tick', now: 1_000 + OBS_PENDING_TIMEOUT_MS });
  assert.deepEqual(late.pending, {});
});

test('a notice goes after 5 seconds and takes nothing else with it', () => {
  let ui = obsUiReducer(INITIAL_OBS_UI, { type: 'error', message: 'x', now: 1_000 });
  ui = obsUiReducer(ui, { type: 'tap', action: 'record.toggle', now: 1_500 });
  assert.equal(obsUiReducer(ui, { type: 'tick', now: 1_000 + OBS_NOTICE_MS - 1 }), ui);
  const later = obsUiReducer(ui, { type: 'tick', now: 1_000 + OBS_NOTICE_MS });
  assert.equal(later.notice, null);
  assert.equal(canTap(later, 'record.toggle', 1_000 + OBS_NOTICE_MS), false);
});

test('only an unconfirmed action asks for a fresh state', () => {
  assert.equal(shouldRefreshAfterError('obs_unconfirmed'), true);
  assert.equal(shouldRefreshAfterError('obs_failed'), false);
  assert.equal(shouldRefreshAfterError(undefined), false);
});

test('an automatic ask is only sent while none is unanswered', () => {
  const first = decideObsAsk(INITIAL_OBS_ASKS, 'auto', 1_000);
  assert.equal(first.send, true);
  // Five panel opens in a row on an old PC: only the first reaches it.
  let tracker = first.tracker;
  for (let i = 0; i < 4; i += 1) {
    const next = decideObsAsk(tracker, 'auto', 2_000 + i);
    assert.equal(next.send, false);
    tracker = next.tracker;
  }
  assert.equal(tracker.unanswered, 1);
});

test('Try again sends at most two more asks per connection, then nothing', () => {
  let tracker = decideObsAsk(INITIAL_OBS_ASKS, 'auto', 0).tracker;
  let sent = 0;
  for (let i = 0; i < 6; i += 1) {
    const next = decideObsAsk(tracker, 'retry', 10_000 + i);
    if (next.send) sent += 1;
    tracker = next.tracker;
  }
  assert.equal(sent, OBS_MAX_RETRIES_PER_CONNECTION);
  assert.ok(tracker.unanswered < 5, 'stays under the old PC limit of 5');
});

test('a PC that never answers never gets 5 asks, across opens and retries', () => {
  let tracker = INITIAL_OBS_ASKS;
  let sent = 0;
  const kinds = ['auto', 'auto', 'retry', 'auto', 'auto', 'retry', 'retry', 'auto'] as const;
  kinds.forEach((kind, i) => {
    const next = decideObsAsk(tracker, kind, i * 100);
    if (next.send) sent += 1;
    tracker = next.tracker;
  });
  assert.equal(sent, 3);
});

test('an answer or a disconnect starts the asking over', () => {
  let tracker = decideObsAsk(INITIAL_OBS_ASKS, 'auto', 0).tracker;
  tracker = decideObsAsk(tracker, 'retry', 1).tracker;
  tracker = decideObsAsk(tracker, 'retry', 2).tracker;
  assert.equal(decideObsAsk(tracker, 'retry', 3).send, false);
  const fresh = resetObsAsks();
  assert.deepEqual(fresh, INITIAL_OBS_ASKS);
  assert.equal(decideObsAsk(fresh, 'auto', 4).send, true);
  assert.equal(decideObsAsk(fresh, 'retry', 4).send, true);
});

test('an ask that waited five seconds unanswered means the PC is too old', () => {
  const tracker = decideObsAsk(INITIAL_OBS_ASKS, 'auto', 1_000).tracker;
  assert.equal(hasWaitedOutObsAsk(INITIAL_OBS_ASKS, 99_000), false);
  assert.equal(hasWaitedOutObsAsk(tracker, 1_000 + OBS_FIRST_ANSWER_WAIT_MS - 1), false);
  assert.equal(hasWaitedOutObsAsk(tracker, 1_000 + OBS_FIRST_ANSWER_WAIT_MS), true);
  // The wait counts from the first unanswered ask, not from later ones.
  const later = decideObsAsk(tracker, 'retry', 4_000).tracker;
  assert.equal(hasWaitedOutObsAsk(later, 1_000 + OBS_FIRST_ANSWER_WAIT_MS), true);
  assert.equal(hasWaitedOutObsAsk(resetObsAsks(), 99_000), false);
});
