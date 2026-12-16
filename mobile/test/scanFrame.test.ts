import assert from 'node:assert/strict';
import test from 'node:test';
import { computeScrimRects, SCAN_FRAME_SIZE_PX } from '../src/utils/scanFrame';
import { PAIRING_HELP_NOTE, PAIRING_HELP_STEPS } from '../src/services/pairingSteps';

test('scrim rectangles surround the scan window without overlapping it', () => {
  const [top, bottom, left, right] = computeScrimRects(390, 844);
  const frameTop = Math.round(844 * 0.14);
  const frameLeft = Math.round((390 - SCAN_FRAME_SIZE_PX) / 2);
  assert.equal(top.height, frameTop);
  assert.equal(bottom.top, frameTop + SCAN_FRAME_SIZE_PX);
  assert.equal(bottom.top + bottom.height, 844);
  assert.equal(left.width, frameLeft);
  assert.equal(right.left, frameLeft + SCAN_FRAME_SIZE_PX);
  assert.equal(right.left + right.width, 390);
  assert.equal(left.height, SCAN_FRAME_SIZE_PX);
});

test('scrim covers the whole screen except the window', () => {
  const rects = computeScrimRects(412, 915);
  const area = rects.reduce((sum, r) => sum + r.width * r.height, 0);
  assert.equal(area, 412 * 915 - SCAN_FRAME_SIZE_PX * SCAN_FRAME_SIZE_PX);
});

test('scrim returns nothing for screens smaller than the window or bad numbers', () => {
  assert.deepEqual(computeScrimRects(200, 800), []);
  assert.deepEqual(computeScrimRects(390, 100), []);
  assert.deepEqual(computeScrimRects(Number.NaN, 800), []);
  assert.deepEqual(computeScrimRects(390, 844, 0), []);
});

test('pairing help lists three steps and a privacy note', () => {
  assert.equal(PAIRING_HELP_STEPS.length, 3);
  assert.ok(PAIRING_HELP_STEPS.every((s) => s.trim().length > 0));
  assert.match(PAIRING_HELP_NOTE, /Wi-Fi/);
});
