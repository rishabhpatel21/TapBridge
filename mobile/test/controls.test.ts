import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INITIAL_CONTROLS_STATE,
  isGroupEnabled,
  reduceControlsMessage
} from '../src/services/controlsState';
import {
  VOLUME_SEND_INTERVAL_MS,
  levelFromPosition,
  shouldSendVolume
} from '../src/services/volumeSlider';
import { powerConfirmCopy } from '../src/services/systemActions';

test('the PC action list is filtered to known actions and clears the error', () => {
  const withError = { ...INITIAL_CONTROLS_STATE, error: 'old' };
  const next = reduceControlsMessage(withError, {
    type: 'system_actions',
    payload: { actions: ['media.next', 'volume.up', 'rm -rf' as never] }
  });
  assert.deepEqual(next.enabled, ['media.next', 'volume.up']);
  assert.equal(next.error, null);
});

test('volume level messages are clamped and keep unknown values null', () => {
  const high = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'volume.level',
    payload: { level: 250, muted: false }
  });
  assert.deepEqual(high.volume, { level: 100, muted: false });
  const unknown = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'volume.level',
    payload: { level: null, muted: null }
  });
  assert.deepEqual(unknown.volume, { level: null, muted: null });
  const bad = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'volume.level',
    payload: { level: Number.NaN, muted: 'yes' as never }
  });
  assert.deepEqual(bad.volume, { level: null, muted: null });
});

test('only control errors become a notice, other errors are ignored', () => {
  const control = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'error',
    payload: { code: 'action_disabled', message: 'This action is turned off on the PC' }
  });
  assert.equal(control.error, 'This action is turned off on the PC');
  const other = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'error',
    payload: { code: 'launcher_rejected', message: 'nope' }
  });
  assert.equal(other, INITIAL_CONTROLS_STATE);
  const uncoded = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'error',
    payload: { message: 'Failed to list apps' }
  });
  assert.equal(uncoded, INITIAL_CONTROLS_STATE);
});

test('unrelated messages leave the state object untouched', () => {
  const state = { ...INITIAL_CONTROLS_STATE };
  assert.equal(reduceControlsMessage(state, { type: 'pong', payload: { ts: 1 } }), state);
});

test('groups are disabled until the PC answers and follow the list afterwards', () => {
  assert.equal(isGroupEnabled(null, 'media'), false);
  assert.equal(isGroupEnabled([], 'volume'), false);
  assert.equal(isGroupEnabled(['media.next', 'volume.up'], 'media'), true);
  assert.equal(isGroupEnabled(['media.next', 'volume.up'], 'power'), false);
  assert.equal(isGroupEnabled(['system.lock'], 'power'), true);
});

test('slider position maps to a level and clamps outside the track', () => {
  assert.equal(levelFromPosition(0, 200), 0);
  assert.equal(levelFromPosition(100, 200), 50);
  assert.equal(levelFromPosition(200, 200), 100);
  assert.equal(levelFromPosition(-40, 200), 0);
  assert.equal(levelFromPosition(999, 200), 100);
  assert.equal(levelFromPosition(10, 0), 0);
  assert.equal(levelFromPosition(Number.NaN, 200), 0);
});

test('dragging sends at most one volume change per interval', () => {
  assert.equal(shouldSendVolume(1000, 0), true);
  assert.equal(shouldSendVolume(1000 + VOLUME_SEND_INTERVAL_MS - 1, 1000), false);
  assert.equal(shouldSendVolume(1000 + VOLUME_SEND_INTERVAL_MS, 1000), true);
});

test('power confirmations name the PC and the action', () => {
  const lock = powerConfirmCopy('system.lock', 'Living Room PC');
  assert.equal(lock.confirmLabel, 'Lock PC');
  assert.match(lock.body, /Living Room PC will lock/);
  const sleep = powerConfirmCopy('system.sleep', '  ');
  assert.equal(sleep.confirmLabel, 'Sleep PC');
  assert.match(sleep.body, /^This PC will go to sleep/);
});

test('a slider position can be turned into a finer scale than 100', () => {
  assert.equal(levelFromPosition(100, 200, 1000), 500);
  assert.equal(levelFromPosition(200, 200, 1000), 1000);
  assert.equal(levelFromPosition(-5, 200, 1000), 0);
  assert.equal(levelFromPosition(1, 3, 1000), 333);
  assert.equal(levelFromPosition(100, 200), 50);
});

test('launch answers with a request id are kept in order, other answers are not', () => {
  let state = INITIAL_CONTROLS_STATE;
  state = reduceControlsMessage(state, {
    type: 'status',
    payload: { ok: true, launchStatus: 'accepted', requestId: 'r1' }
  });
  state = reduceControlsMessage(state, {
    type: 'status',
    payload: { ok: true, launchStatus: 'accepted' }
  });
  state = reduceControlsMessage(state, {
    type: 'status',
    payload: { ok: true, launchStatus: 'unknown', requestId: 'r2' }
  });
  state = reduceControlsMessage(state, {
    type: 'error',
    payload: { code: 'launcher_rejected', message: 'No', requestId: 'r3' }
  });
  state = reduceControlsMessage(state, { type: 'error', payload: { message: 'no id' } });
  assert.deepEqual(
    state.launchAnswers.map((entry) => [entry.seq, entry.requestId, entry.outcome]),
    [
      [1, 'r1', 'accepted'],
      [2, 'r3', 'failed']
    ]
  );
});
