import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GRID_GAP_PX,
  gridHeight,
  gridMetrics,
  indexAtPoint,
  moveItem,
  slotPosition
} from '../src/services/gridLayout';

const m = gridMetrics(370); // four columns, 10px gaps

test('grid metrics split the width into four equal columns', () => {
  assert.equal(m.columns, 4);
  assert.equal(m.cellWidth, 85);
  assert.equal(m.cellWidth * 4 + GRID_GAP_PX * 3 <= 370, true);
  assert.ok(m.cellHeight > m.cellWidth);
});

test('metrics never go negative for a tiny or zero width', () => {
  assert.equal(gridMetrics(0).cellWidth, 0);
  assert.equal(gridMetrics(10).cellWidth, 0);
});

test('slots fill left to right, then wrap to the next row', () => {
  assert.deepEqual(slotPosition(0, m), { x: 0, y: 0 });
  assert.deepEqual(slotPosition(3, m), { x: 3 * 95, y: 0 });
  assert.deepEqual(slotPosition(4, m), { x: 0, y: m.cellHeight + 10 });
});

test('grid height covers every row and nothing for an empty list', () => {
  assert.equal(gridHeight(0, m), 0);
  assert.equal(gridHeight(4, m), m.cellHeight);
  assert.equal(gridHeight(5, m), 2 * m.cellHeight + 10);
});

test('a point maps to the slot it is over and clamps to existing slots', () => {
  assert.equal(indexAtPoint({ x: 5, y: 5 }, m, 10), 0);
  assert.equal(indexAtPoint({ x: 100, y: 5 }, m, 10), 1);
  assert.equal(indexAtPoint({ x: 5, y: m.cellHeight + 20 }, m, 10), 4);
  assert.equal(indexAtPoint({ x: 9999, y: 9999 }, m, 6), 5);
  assert.equal(indexAtPoint({ x: -50, y: -50 }, m, 6), 0);
  assert.equal(indexAtPoint({ x: 10, y: 10 }, m, 0), 0);
});

test('moveItem reorders without mutating the input', () => {
  const original = ['a', 'b', 'c', 'd'];
  assert.deepEqual(moveItem(original, 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moveItem(original, 3, 0), ['d', 'a', 'b', 'c']);
  assert.deepEqual(original, ['a', 'b', 'c', 'd']);
});

test('moveItem ignores no-op and out-of-range moves', () => {
  const list = ['a', 'b', 'c'];
  assert.deepEqual(moveItem(list, 1, 1), list);
  assert.deepEqual(moveItem(list, -1, 1), list);
  assert.deepEqual(moveItem(list, 1, 5), list);
});

test('eight landscape columns keep tiles near the portrait size', () => {
  const wide = gridMetrics(650, 8);
  assert.equal(wide.columns, 8);
  assert.equal(wide.cellWidth, 72);
  assert.deepEqual(slotPosition(8, wide), { x: 0, y: wide.cellHeight + GRID_GAP_PX });
  assert.equal(indexAtPoint({ x: 7 * 82 + 10, y: 5 }, wide, 20), 7);
});
