import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DRAG_CLAIM_DISTANCE_PX,
  gesturePageX,
  isHorizontalDrag,
  markMeasured,
  moveGesture,
  startGesture
} from '../src/services/volumeSlider';

test('a drag is horizontal once it moved more than 6 px sideways and more sideways than up or down', () => {
  assert.equal(DRAG_CLAIM_DISTANCE_PX, 6);
  assert.equal(isHorizontalDrag(10, 2), true);
  assert.equal(isHorizontalDrag(-10, 2), true);
  assert.equal(isHorizontalDrag(6, 0), false);
  assert.equal(isHorizontalDrag(7, 0), true);
  assert.equal(isHorizontalDrag(0, 30), false);
  assert.equal(isHorizontalDrag(12, 12), false);
  assert.equal(isHorizontalDrag(12, -30), false);
  assert.equal(isHorizontalDrag(Number.NaN, 0), false);
});

test('a gesture gives no position until its own measurement has answered', () => {
  let gesture = startGesture(1, 120);
  assert.equal(gesturePageX(gesture), null);
  gesture = moveGesture(gesture, 150);
  gesture = moveGesture(gesture, 180);
  assert.equal(gesturePageX(gesture), null);
  gesture = markMeasured(gesture);
  // The newest position seen is the one used.
  assert.equal(gesturePageX(gesture), 180);
  assert.equal(gesturePageX(moveGesture(gesture, 200)), 200);
});

test('a new gesture starts unmeasured, whatever the last one did', () => {
  const first = markMeasured(startGesture(1, 50));
  const second = startGesture(2, 90);
  assert.equal(gesturePageX(first), 50);
  assert.equal(gesturePageX(second), null);
  assert.notEqual(first.id, second.id);
  assert.equal(gesturePageX(null), null);
});
