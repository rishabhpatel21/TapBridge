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
