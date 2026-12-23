import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOTH_OFF_NOTICE,
  CLOSING_OFF_NOTICE,
  MENU_ANCHOR_GAP_PX,
  MENU_EDGE_PX,
  MENU_WIDTH_PX,
  MOVING_OFF_NOTICE,
  buildRunningRows,
  currentScreenId,
  menuHeight,
  menuItemLabel,
  menuPlacement,
  menuTitle,
  modalNotice,
  moveButtonLabel,
  moveOffered,
  parseRunningResult,
  runningActionMessage,
  runningMoveMessage,
  type RunningManage
} from '../src/services/runningApps';
import type { RunningApp, Screen } from '../src/types/ws';

const screen = (n: number, main = n === 1): Screen => ({
  id: `scr:${String(n).padStart(16, '0')}`,
  number: n,
  main,
  x: (n - 1) * 1920,
  y: 0,
  width: 1920,
  height: 1080
});
const TWO = [screen(1), screen(2)];
const ON: RunningManage = { close: true, screens: true, move: true };
const app = (extra: Partial<RunningApp> = {}): RunningApp => ({
  id: 'run:1',
  name: 'Discord',
  state: 'open',
  windows: 1,
  ...extra
});

test('a move is sent only when the PC offers it, lists two screens and knows the screen', () => {
  assert.deepEqual(runningMoveMessage(ON, TWO, 'run:1', TWO[1].id), {
    type: 'running.action',
    payload: { action: 'move', id: 'run:1', screenId: TWO[1].id }
  });
  assert.equal(
    runningMoveMessage({ close: true, screens: true, move: false }, TWO, 'a', TWO[1].id),
    null
  );
  assert.equal(runningMoveMessage({ close: true, screens: true }, TWO, 'a', TWO[1].id), null);
  assert.equal(runningMoveMessage({ close: true, move: true }, TWO, 'a', TWO[1].id), null);
  assert.equal(runningMoveMessage(ON, [screen(1)], 'a', TWO[0].id), null);
  assert.equal(runningMoveMessage(ON, TWO, 'a', 'scr:ffffffffffffffff'), null);
  assert.equal(runningMoveMessage(null, TWO, 'a', TWO[1].id), null);
  assert.equal(moveOffered(ON, TWO), true);
});

test('the plain action message never carries a move', () => {
  assert.equal(runningActionMessage(ON, 'move', 'run:1'), null);
  assert.deepEqual(runningActionMessage(ON, 'focus', 'run:1'), {
    type: 'running.action',
    payload: { action: 'focus', id: 'run:1' }
  });
});

test('a row shows the move button only when moving is offered and it is not in the Force close state', () => {
  const rows = (stillOpen: string[], manage: RunningManage = ON, screens = TWO) =>
    buildRunningRows([app()], manage, stillOpen, screens)[0];
  assert.equal(rows([]).showMove, true);
  assert.equal(rows(['run:1']).showMove, false);
  assert.equal(rows([], { close: true, screens: true, move: false }).showMove, false);
  assert.equal(rows([], ON, [screen(1)]).showMove, false);
  assert.equal(
    rows([], { close: false, screens: true, move: true }).showMove,
    true,
    'closing off keeps moving'
  );
});

test("the current screen is the first of the app's screens that the PC lists", () => {
  assert.equal(
    currentScreenId(app({ screenIds: ['scr:ffffffffffffffff', TWO[1].id] }), TWO),
    TWO[1].id
  );
  assert.equal(currentScreenId(app({ screenIds: [TWO[0].id, TWO[1].id] }), TWO), TWO[0].id);
  assert.equal(currentScreenId(app(), TWO), null);
  assert.equal(currentScreenId(app({ screenIds: ['scr:ffffffffffffffff'] }), TWO), null);
});

test('the notice only talks about moving when it could be used', () => {
  assert.equal(modalNotice(ON, TWO), null);
  assert.equal(modalNotice({ close: true, screens: true, move: false }, TWO), MOVING_OFF_NOTICE);
  assert.equal(modalNotice({ close: false, screens: true, move: false }, TWO), BOTH_OFF_NOTICE);
  assert.equal(modalNotice({ close: false, screens: true, move: true }, TWO), CLOSING_OFF_NOTICE);
  // One screen, or a PC without the move flag: nothing about moving.
  assert.equal(modalNotice({ close: true, screens: true, move: false }, [screen(1)]), null);
  assert.equal(
    modalNotice({ close: false, screens: true, move: false }, [screen(1)]),
    CLOSING_OFF_NOTICE
  );
  assert.equal(modalNotice({ close: true, screens: true }, TWO), null);
  assert.equal(modalNotice({ close: false }, TWO), CLOSING_OFF_NOTICE);
  assert.equal(
    MOVING_OFF_NOTICE,
    'Moving windows is off. To use it, turn on "Move windows" in TapBridge Settings on your PC.'
  );
});

test('the new result codes of a move are understood', () => {
  for (const code of ['moving_off', 'fullscreen', 'screen_missing'] as const) {
    const result = parseRunningResult({
      action: 'move',
      id: 'run:1',
      ok: false,
      code,
      message: 'x'
    });
    assert.equal(result?.code, code);
    assert.equal(result?.action, 'move');
  }
});

test('menu texts', () => {
  assert.equal(menuTitle('Discord'), 'MOVE DISCORD TO');
  assert.equal(moveButtonLabel('Discord'), 'Move Discord to another screen');
  assert.equal(menuItemLabel(TWO[1], true), 'Screen 2, here now');
  assert.equal(menuItemLabel(TWO[0], false), 'Screen 1, main');
  assert.equal(menuItemLabel(screen(3), false), 'Screen 3');
});

const base = {
  window: { width: 390, height: 844 },
  insets: { top: 47, bottom: 34, left: 0, right: 0 },
  landscape: false
};

test('portrait: right edge on the row, 9 px under the button', () => {
  const placed = menuPlacement({
    ...base,
    itemCount: 2,
    row: { x: 16, y: 300, width: 358, height: 58 },
    button: { x: 270, y: 308, width: 40, height: 40 }
  });
  assert.equal(placed.left, 16 + 358 - MENU_WIDTH_PX);
  assert.equal(placed.top, 308 + 40 + MENU_ANCHOR_GAP_PX);
  assert.equal(placed.maxHeight, menuHeight(2));
});

test('portrait: above the button when there is no room below, scrolling when neither fits', () => {
  const low = menuPlacement({
    ...base,
    itemCount: 3,
    row: { x: 16, y: 700, width: 358, height: 58 },
    button: { x: 270, y: 708, width: 40, height: 40 }
  });
  assert.equal(low.top, 708 - MENU_ANCHOR_GAP_PX - menuHeight(3));
  const many = menuPlacement({
    ...base,
    window: { width: 390, height: 400 },
    itemCount: 8,
    row: { x: 16, y: 180, width: 358, height: 58 },
    button: { x: 270, y: 188, width: 40, height: 40 }
  });
  assert.ok(many.maxHeight < menuHeight(8), 'it scrolls');
  assert.ok(many.top >= base.insets.top + MENU_EDGE_PX);
  assert.ok(many.top + many.maxHeight <= 400 - base.insets.bottom - MENU_EDGE_PX);
});

test('landscape: to the right for the left column, to the left for the right column, always inside', () => {
  const land = {
    window: { width: 844, height: 390 },
    insets: { top: 0, bottom: 21, left: 47, right: 47 },
    landscape: true
  };
  const leftRow = menuPlacement({
    ...land,
    itemCount: 2,
    row: { x: 100, y: 120, width: 300, height: 58 },
    button: { x: 350, y: 128, width: 40, height: 40 }
  });
  assert.equal(leftRow.left, 100 + 300 + MENU_ANCHOR_GAP_PX);
  const rightRow = menuPlacement({
    ...land,
    itemCount: 2,
    row: { x: 440, y: 120, width: 300, height: 58 },
    button: { x: 690, y: 128, width: 40, height: 40 }
  });
  assert.equal(rightRow.left, 440 - MENU_ANCHOR_GAP_PX - MENU_WIDTH_PX);
  const edge = menuPlacement({
    ...land,
    itemCount: 8,
    row: { x: 440, y: 300, width: 380, height: 58 },
    button: { x: 770, y: 308, width: 40, height: 40 }
  });
  assert.ok(edge.left + edge.width <= 844 - land.insets.right - MENU_EDGE_PX);
  assert.ok(edge.left >= land.insets.left + MENU_EDGE_PX);
  assert.ok(edge.top + edge.maxHeight <= 390 - land.insets.bottom - MENU_EDGE_PX);
  assert.ok(edge.maxHeight > 0);
});
