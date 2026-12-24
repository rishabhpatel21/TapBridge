import test from 'node:test';
import assert from 'node:assert/strict';
import { equalSlot, pillTarget } from '../src/services/slidingPill';

test('the pill sits in the measured slot of the active tab', () => {
  const layouts = { a: { x: 4, width: 80 }, b: { x: 84, width: 100 } };
  assert.deepEqual(pillTarget(layouts, 'b'), { x: 84, width: 100 });
});

test('no pill until the active tab is measured, or when nothing is active', () => {
  assert.equal(pillTarget({}, 'a'), null);
  assert.equal(pillTarget({ a: { x: 0, width: 80 } }, null), null);
  assert.equal(pillTarget({ a: { x: 0, width: 0 } }, 'a'), null);
  assert.equal(pillTarget({ a: { x: Number.NaN, width: 40 } }, 'a'), null);
});

test('a switch splits its track into equal slots', () => {
  assert.deepEqual(equalSlot(0, 2, 200), { x: 0, width: 100 });
  assert.deepEqual(equalSlot(1, 2, 200), { x: 100, width: 100 });
  assert.equal(equalSlot(2, 2, 200), null);
  assert.equal(equalSlot(0, 2, 0), null);
  assert.equal(equalSlot(-1, 2, 200), null);
});
