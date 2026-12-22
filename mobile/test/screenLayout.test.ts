import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LANDSCAPE_COLUMNS,
  PORTRAIT_COLUMNS,
  gridColumns,
  isLandscape,
  screenLayout
} from '../src/services/screenLayout';

test('phones held upright are portrait and keep four columns', () => {
  assert.equal(isLandscape(390, 844), false);
  assert.equal(gridColumns(390, 844), PORTRAIT_COLUMNS);
});

test('phones on their side are landscape with a wider grid', () => {
  assert.equal(isLandscape(844, 390), true);
  assert.equal(gridColumns(844, 390), LANDSCAPE_COLUMNS);
});

test('small landscape screens drop columns but never below four', () => {
  assert.equal(gridColumns(568, 320), 5);
  assert.equal(gridColumns(480, 320), PORTRAIT_COLUMNS);
});

test('near-square screens such as split windows count as portrait', () => {
  assert.equal(isLandscape(600, 560), false);
  assert.equal(gridColumns(600, 560), PORTRAIT_COLUMNS);
});

test('zero or invalid sizes fall back to portrait', () => {
  assert.equal(isLandscape(0, 0), false);
  assert.deepEqual(screenLayout(0, 800), { landscape: false, columns: PORTRAIT_COLUMNS });
});
