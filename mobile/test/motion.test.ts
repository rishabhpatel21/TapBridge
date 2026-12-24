import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SHAKE_SWINGS,
  STAGGER_MS,
  allowsLoops,
  allowsShake,
  motionDuration,
  shakeOffsets,
  staggerDelay,
  ENTER_MS
} from '../src/theme/motion';

test('durations pass through normally and collapse to 0 under reduced motion', () => {
  assert.equal(motionDuration(ENTER_MS, false), ENTER_MS);
  assert.equal(motionDuration(ENTER_MS, true), 0);
});

test('invalid durations become 0 instead of NaN or negative times', () => {
  assert.equal(motionDuration(Number.NaN, false), 0);
  assert.equal(motionDuration(-5, false), 0);
  assert.equal(motionDuration(Infinity, false), 0);
});

test('reduced motion allows no loops and no shake', () => {
  assert.equal(allowsLoops(true), false);
  assert.equal(allowsShake(true), false);
  assert.equal(allowsLoops(false), true);
  assert.equal(allowsShake(false), true);
  assert.deepEqual(shakeOffsets(true), []);
});

test('a shake swings both ways, shrinks and ends at rest', () => {
  const offsets = shakeOffsets(false);
  assert.equal(offsets.length, SHAKE_SWINGS * 2 + 1);
  assert.equal(offsets[offsets.length - 1], 0);
  assert.ok(offsets[0] > 0 && offsets[1] < 0);
  assert.ok(Math.abs(offsets[offsets.length - 2]) < Math.abs(offsets[0]));
});

test('stagger delays step by item and are all 0 under reduced motion', () => {
  assert.equal(staggerDelay(0, false), 0);
  assert.equal(staggerDelay(2, false), 2 * STAGGER_MS);
  assert.equal(staggerDelay(2, true), 0);
  assert.equal(staggerDelay(-1, false), 0);
  assert.equal(staggerDelay(Number.NaN, false), 0);
});

import {
  DOT_PULSE_MS,
  ITEM_STAGGER_CAP,
  ITEM_STAGGER_MS,
  dotModeFor,
  itemStaggerDelay,
  toggleTarget
} from '../src/theme/motion';

test('tiles stagger 30 ms apart and the delay stops growing at the 12th tile', () => {
  assert.equal(ITEM_STAGGER_MS, 30);
  assert.equal(itemStaggerDelay(0, false), 0);
  assert.equal(itemStaggerDelay(1, false), 30);
  assert.equal(itemStaggerDelay(ITEM_STAGGER_CAP - 1, false), 330);
  assert.equal(itemStaggerDelay(ITEM_STAGGER_CAP, false), 330);
  assert.equal(itemStaggerDelay(500, false), 330);
});

test('no stagger under reduced motion or for a bad index', () => {
  assert.equal(itemStaggerDelay(5, true), 0);
  assert.equal(itemStaggerDelay(-1, false), 0);
  assert.equal(itemStaggerDelay(Number.NaN, false), 0);
});

test('the connection dot pulses while connecting, is solid when connected, and fades to lost', () => {
  assert.equal(dotModeFor('connecting'), 'pulse');
  assert.equal(dotModeFor('connected'), 'solid');
  assert.equal(dotModeFor('disconnected'), 'lost');
  assert.equal(dotModeFor('error'), 'lost');
  assert.ok(DOT_PULSE_MS > 0);
});

test('toggleTarget maps on and off to 1 and 0', () => {
  assert.equal(toggleTarget(true), 1);
  assert.equal(toggleTarget(false), 0);
});

test('the slider thumb grows only while it is held', async () => {
  const { thumbScaleFor, THUMB_SCALE_DRAG } = await import('../src/theme/motion');
  assert.equal(thumbScaleFor(true), THUMB_SCALE_DRAG);
  assert.equal(thumbScaleFor(false), 1);
});

test('tablets show sheets as centred dialogs and phones keep them as sheets', async () => {
  const { modalPresentation } = await import('../src/theme/motion');
  assert.equal(modalPresentation('sheet', true), 'center');
  assert.equal(modalPresentation('sheet', false), 'sheet');
  assert.equal(modalPresentation('center', false), 'center');
  assert.equal(modalPresentation('center', true), 'center');
});

test('the play and pause glyphs map to 0 and 1', async () => {
  const { playPauseProgress } = await import('../src/theme/motion');
  assert.equal(playPauseProgress(true), 1);
  assert.equal(playPauseProgress(false), 0);
});
