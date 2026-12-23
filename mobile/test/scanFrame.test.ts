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

import {
  scanFrame,
  scanSheetRect,
  scrimRectsAround,
  TABLET_SCAN_FRAME_SIZE_PX,
  TABLET_SCAN_PANEL_WIDTH_PX,
  TABLET_SCAN_SHEET_MAX_WIDTH_PX
} from '../src/utils/scanFrame';

test('phones keep the original scan window and no side card', () => {
  assert.deepEqual(scanFrame(390, 844, false, false), {
    size: SCAN_FRAME_SIZE_PX,
    top: Math.round(844 * 0.14),
    left: Math.round((390 - SCAN_FRAME_SIZE_PX) / 2)
  });
  assert.equal(scanSheetRect(390, false, false), null);
  assert.deepEqual(
    scrimRectsAround(390, 844, scanFrame(390, 844, false, false)),
    computeScrimRects(390, 844)
  );
});

test('tablet portrait centres a larger window with a capped, centred steps card', () => {
  const frame = scanFrame(820, 1180, true, false);
  assert.equal(frame.size, TABLET_SCAN_FRAME_SIZE_PX);
  assert.equal(frame.left * 2 + frame.size, 820);
  const sheet = scanSheetRect(820, true, false);
  assert.deepEqual(sheet, {
    placement: 'bottom',
    left: Math.round((820 - TABLET_SCAN_SHEET_MAX_WIDTH_PX) / 2),
    width: TABLET_SCAN_SHEET_MAX_WIDTH_PX
  });
});

test('tablet landscape puts the camera window left of the steps card', () => {
  const frame = scanFrame(1180, 820, true, true);
  const sheet = scanSheetRect(1180, true, true);
  assert.equal(sheet?.placement, 'side');
  assert.equal(sheet?.width, TABLET_SCAN_PANEL_WIDTH_PX);
  const cardLeft =
    1180 - (sheet && 'right' in sheet ? sheet.right : 0) - TABLET_SCAN_PANEL_WIDTH_PX;
  assert.ok(frame.left + frame.size < cardLeft, 'window ends before the card starts');
  assert.ok(frame.left > 0);
  assert.equal(frame.top * 2 + frame.size, 820);
});

test('a narrow tablet window shrinks the scan window instead of overflowing', () => {
  const frame = scanFrame(600, 960, true, false);
  assert.ok(frame.size <= 600 - 96);
  assert.ok(frame.left >= 0);
  const landscape = scanFrame(960, 600, true, true);
  assert.ok(landscape.size >= 160 && landscape.top >= 0);
});

test('bad sizes fall back to the phone window and no card', () => {
  assert.equal(scanFrame(0, 0, true, true).size, SCAN_FRAME_SIZE_PX);
  assert.equal(scanFrame(Number.NaN, 800, true, false).size, SCAN_FRAME_SIZE_PX);
  assert.equal(scanSheetRect(0, true, false), null);
  assert.deepEqual(scrimRectsAround(820, 1180, { top: Number.NaN, left: 0, size: 340 }), []);
  assert.deepEqual(scrimRectsAround(300, 1180, { top: 10, left: 0, size: 340 }), []);
});

test('scrim around a tablet window covers everything but the window', () => {
  const frame = scanFrame(1180, 820, true, true);
  const area = scrimRectsAround(1180, 820, frame).reduce((sum, r) => sum + r.width * r.height, 0);
  assert.equal(area, 1180 * 820 - frame.size * frame.size);
});
