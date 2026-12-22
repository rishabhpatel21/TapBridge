import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REOPEN_GUARD_MS,
  computePopoverPosition,
  isClickThatClosedPopover
} from '../src/trayPosition';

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

test('hugs the bottom edge even when the reported tray icon position is stale', () => {
  // Auto-hide taskbar: the work area is the whole screen and the icon reports a mid-screen y.
  const full = { x: 0, y: 0, width: 1920, height: 1080 };
  const pos = computePopoverPosition({ x: 1700, y: 700, width: 24, height: 24 }, popover, full);
  assert.equal(pos.y, 1080 - 500 - 8);
  assert.equal(pos.x, 1700 + 12 - 160);
});

test('uses the secondary monitor work area offsets', () => {
  const second = { x: 1920, y: 0, width: 1920, height: 1040 };
  const pos = computePopoverPosition({ x: 3800, y: 1045, width: 24, height: 24 }, popover, second);
  assert.equal(pos.x, 1920 + 1920 - 320 - 8);
  assert.equal(pos.y, 1040 - 500 - 8);
});

test('a tray click right after the popover closed on blur does not reopen it', () => {
  assert.equal(isClickThatClosedPopover(null, 1000), false);
  assert.equal(isClickThatClosedPopover(1000, 1000 + REOPEN_GUARD_MS - 1), true);
  assert.equal(isClickThatClosedPopover(1000, 1000 + REOPEN_GUARD_MS), false);
});
