import test from 'node:test';
import assert from 'node:assert/strict';
import { scaled } from '../src/services/tileScale';
import { TABLET_TILE_SCALE } from '../src/services/screenLayout';

test('a scale of 1 leaves phone sizes exactly as they are', () => {
  assert.equal(scaled(40, 1), 40);
  assert.equal(scaled(11, 1), 11);
});

test('the tablet scale enlarges sizes by about a third and rounds to whole dp', () => {
  assert.equal(scaled(40, TABLET_TILE_SCALE), 54);
  assert.equal(scaled(24, TABLET_TILE_SCALE), 32);
  assert.equal(scaled(11, TABLET_TILE_SCALE), 15);
});

test('an invalid scale keeps the original size', () => {
  assert.equal(scaled(40, 0), 40);
  assert.equal(scaled(40, -2), 40);
  assert.equal(scaled(40, Number.NaN), 40);
  assert.equal(scaled(40, Infinity), 40);
});
