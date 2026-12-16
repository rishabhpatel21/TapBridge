import test from 'node:test';
import assert from 'node:assert/strict';
import { computePopoverPosition } from '../src/trayPosition';

const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
const popover = { width: 320, height: 500 };

test('places the popover above a bottom-right tray icon, inside the work area', () => {
  const pos = computePopoverPosition(
    { x: 1880, y: 1045, width: 24, height: 24 },
    popover,
    workArea
  );
  assert.equal(pos.x, 1920 - 320 - 8);
  assert.equal(pos.y, 1040 - 500 - 8); // clamped to the work area's bottom edge
});

test('places the popover below a top menu bar icon', () => {
  const pos = computePopoverPosition({ x: 800, y: 0, width: 24, height: 24 }, popover, {
    ...workArea,
    y: 24,
    height: 1016
  });
  assert.equal(pos.y, 24 + 8);
  assert.equal(pos.x, 800 + 12 - 160);
});

test('falls back to the bottom-right corner when tray bounds are empty', () => {
  const pos = computePopoverPosition({ x: 0, y: 0, width: 0, height: 0 }, popover, workArea);
  assert.deepEqual(pos, { x: 1920 - 320 - 8, y: 1040 - 500 - 8 });
});
