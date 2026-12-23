"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const runningApps_1 = require("../src/services/runningApps");
const screen = (n, main = n === 1) => ({
    id: `scr:${String(n).padStart(16, '0')}`,
    number: n,
    main,
    x: (n - 1) * 1920,
    y: 0,
    width: 1920,
    height: 1080
});
const TWO = [screen(1), screen(2)];
const ON = { close: true, screens: true, move: true };
const app = (extra = {}) => ({
    id: 'run:1',
    name: 'Discord',
    state: 'open',
    windows: 1,
    ...extra
});
(0, node_test_1.default)('a move is sent only when the PC offers it, lists two screens and knows the screen', () => {
    strict_1.default.deepEqual((0, runningApps_1.runningMoveMessage)(ON, TWO, 'run:1', TWO[1].id), {
        type: 'running.action',
        payload: { action: 'move', id: 'run:1', screenId: TWO[1].id }
    });
    strict_1.default.equal((0, runningApps_1.runningMoveMessage)({ close: true, screens: true, move: false }, TWO, 'a', TWO[1].id), null);
    strict_1.default.equal((0, runningApps_1.runningMoveMessage)({ close: true, screens: true }, TWO, 'a', TWO[1].id), null);
    strict_1.default.equal((0, runningApps_1.runningMoveMessage)({ close: true, move: true }, TWO, 'a', TWO[1].id), null);
    strict_1.default.equal((0, runningApps_1.runningMoveMessage)(ON, [screen(1)], 'a', TWO[0].id), null);
    strict_1.default.equal((0, runningApps_1.runningMoveMessage)(ON, TWO, 'a', 'scr:ffffffffffffffff'), null);
    strict_1.default.equal((0, runningApps_1.runningMoveMessage)(null, TWO, 'a', TWO[1].id), null);
    strict_1.default.equal((0, runningApps_1.moveOffered)(ON, TWO), true);
});
(0, node_test_1.default)('the plain action message never carries a move', () => {
    strict_1.default.equal((0, runningApps_1.runningActionMessage)(ON, 'move', 'run:1'), null);
    strict_1.default.deepEqual((0, runningApps_1.runningActionMessage)(ON, 'focus', 'run:1'), {
        type: 'running.action',
        payload: { action: 'focus', id: 'run:1' }
    });
});
(0, node_test_1.default)('a row shows the move button only when moving is offered and it is not in the Force close state', () => {
    const rows = (stillOpen, manage = ON, screens = TWO) => (0, runningApps_1.buildRunningRows)([app()], manage, stillOpen, screens)[0];
    strict_1.default.equal(rows([]).showMove, true);
    strict_1.default.equal(rows(['run:1']).showMove, false);
    strict_1.default.equal(rows([], { close: true, screens: true, move: false }).showMove, false);
    strict_1.default.equal(rows([], ON, [screen(1)]).showMove, false);
    strict_1.default.equal(rows([], { close: false, screens: true, move: true }).showMove, true, 'closing off keeps moving');
});
(0, node_test_1.default)("the current screen is the first of the app's screens that the PC lists", () => {
    strict_1.default.equal((0, runningApps_1.currentScreenId)(app({ screenIds: ['scr:ffffffffffffffff', TWO[1].id] }), TWO), TWO[1].id);
    strict_1.default.equal((0, runningApps_1.currentScreenId)(app({ screenIds: [TWO[0].id, TWO[1].id] }), TWO), TWO[0].id);
    strict_1.default.equal((0, runningApps_1.currentScreenId)(app(), TWO), null);
    strict_1.default.equal((0, runningApps_1.currentScreenId)(app({ screenIds: ['scr:ffffffffffffffff'] }), TWO), null);
});
(0, node_test_1.default)('the notice only talks about moving when it could be used', () => {
    strict_1.default.equal((0, runningApps_1.modalNotice)(ON, TWO), null);
    strict_1.default.equal((0, runningApps_1.modalNotice)({ close: true, screens: true, move: false }, TWO), runningApps_1.MOVING_OFF_NOTICE);
    strict_1.default.equal((0, runningApps_1.modalNotice)({ close: false, screens: true, move: false }, TWO), runningApps_1.BOTH_OFF_NOTICE);
    strict_1.default.equal((0, runningApps_1.modalNotice)({ close: false, screens: true, move: true }, TWO), runningApps_1.CLOSING_OFF_NOTICE);
    // One screen, or a PC without the move flag: nothing about moving.
    strict_1.default.equal((0, runningApps_1.modalNotice)({ close: true, screens: true, move: false }, [screen(1)]), null);
    strict_1.default.equal((0, runningApps_1.modalNotice)({ close: false, screens: true, move: false }, [screen(1)]), runningApps_1.CLOSING_OFF_NOTICE);
    strict_1.default.equal((0, runningApps_1.modalNotice)({ close: true, screens: true }, TWO), null);
    strict_1.default.equal((0, runningApps_1.modalNotice)({ close: false }, TWO), runningApps_1.CLOSING_OFF_NOTICE);
    strict_1.default.equal(runningApps_1.MOVING_OFF_NOTICE, 'Moving windows is off. To use it, turn on "Move windows" in TapBridge Settings on your PC.');
});
(0, node_test_1.default)('the new result codes of a move are understood', () => {
    for (const code of ['moving_off', 'fullscreen', 'screen_missing']) {
        const result = (0, runningApps_1.parseRunningResult)({
            action: 'move',
            id: 'run:1',
            ok: false,
            code,
            message: 'x'
        });
        strict_1.default.equal(result?.code, code);
        strict_1.default.equal(result?.action, 'move');
    }
});
(0, node_test_1.default)('menu texts', () => {
    strict_1.default.equal((0, runningApps_1.menuTitle)('Discord'), 'MOVE DISCORD TO');
    strict_1.default.equal((0, runningApps_1.moveButtonLabel)('Discord'), 'Move Discord to another screen');
    strict_1.default.equal((0, runningApps_1.menuItemLabel)(TWO[1], true), 'Screen 2, here now');
    strict_1.default.equal((0, runningApps_1.menuItemLabel)(TWO[0], false), 'Screen 1, main');
    strict_1.default.equal((0, runningApps_1.menuItemLabel)(screen(3), false), 'Screen 3');
});
const base = {
    window: { width: 390, height: 844 },
    insets: { top: 47, bottom: 34, left: 0, right: 0 },
    landscape: false
};
(0, node_test_1.default)('portrait: right edge on the row, 9 px under the button', () => {
    const placed = (0, runningApps_1.menuPlacement)({
        ...base,
        itemCount: 2,
        row: { x: 16, y: 300, width: 358, height: 58 },
        button: { x: 270, y: 308, width: 40, height: 40 }
    });
    strict_1.default.equal(placed.left, 16 + 358 - runningApps_1.MENU_WIDTH_PX);
    strict_1.default.equal(placed.top, 308 + 40 + runningApps_1.MENU_ANCHOR_GAP_PX);
    strict_1.default.equal(placed.maxHeight, (0, runningApps_1.menuHeight)(2));
});
(0, node_test_1.default)('portrait: above the button when there is no room below, scrolling when neither fits', () => {
    const low = (0, runningApps_1.menuPlacement)({
        ...base,
        itemCount: 3,
        row: { x: 16, y: 700, width: 358, height: 58 },
        button: { x: 270, y: 708, width: 40, height: 40 }
    });
    strict_1.default.equal(low.top, 708 - runningApps_1.MENU_ANCHOR_GAP_PX - (0, runningApps_1.menuHeight)(3));
    const many = (0, runningApps_1.menuPlacement)({
        ...base,
        window: { width: 390, height: 400 },
        itemCount: 8,
        row: { x: 16, y: 180, width: 358, height: 58 },
        button: { x: 270, y: 188, width: 40, height: 40 }
    });
    strict_1.default.ok(many.maxHeight < (0, runningApps_1.menuHeight)(8), 'it scrolls');
    strict_1.default.ok(many.top >= base.insets.top + runningApps_1.MENU_EDGE_PX);
    strict_1.default.ok(many.top + many.maxHeight <= 400 - base.insets.bottom - runningApps_1.MENU_EDGE_PX);
});
(0, node_test_1.default)('landscape: to the right for the left column, to the left for the right column, always inside', () => {
    const land = {
        window: { width: 844, height: 390 },
        insets: { top: 0, bottom: 21, left: 47, right: 47 },
        landscape: true
    };
    const leftRow = (0, runningApps_1.menuPlacement)({
        ...land,
        itemCount: 2,
        row: { x: 100, y: 120, width: 300, height: 58 },
        button: { x: 350, y: 128, width: 40, height: 40 }
    });
    strict_1.default.equal(leftRow.left, 100 + 300 + runningApps_1.MENU_ANCHOR_GAP_PX);
    const rightRow = (0, runningApps_1.menuPlacement)({
        ...land,
        itemCount: 2,
        row: { x: 440, y: 120, width: 300, height: 58 },
        button: { x: 690, y: 128, width: 40, height: 40 }
    });
    strict_1.default.equal(rightRow.left, 440 - runningApps_1.MENU_ANCHOR_GAP_PX - runningApps_1.MENU_WIDTH_PX);
    const edge = (0, runningApps_1.menuPlacement)({
        ...land,
        itemCount: 8,
        row: { x: 440, y: 300, width: 380, height: 58 },
        button: { x: 770, y: 308, width: 40, height: 40 }
    });
    strict_1.default.ok(edge.left + edge.width <= 844 - land.insets.right - runningApps_1.MENU_EDGE_PX);
    strict_1.default.ok(edge.left >= land.insets.left + runningApps_1.MENU_EDGE_PX);
    strict_1.default.ok(edge.top + edge.maxHeight <= 390 - land.insets.bottom - runningApps_1.MENU_EDGE_PX);
    strict_1.default.ok(edge.maxHeight > 0);
});
(0, node_test_1.default)('tablet portrait: the menu hangs under the button inside the centred sheet', () => {
    const tabletPortrait = {
        window: { width: 820, height: 1180 },
        insets: { top: 24, bottom: 20, left: 0, right: 0 },
        landscape: false
    };
    const placed = (0, runningApps_1.menuPlacement)({
        ...tabletPortrait,
        itemCount: 3,
        row: { x: 90, y: 500, width: 640, height: 58 },
        button: { x: 680, y: 508, width: 40, height: 40 }
    });
    strict_1.default.equal(placed.left, 90 + 640 - runningApps_1.MENU_WIDTH_PX);
    strict_1.default.equal(placed.top, 508 + 40 + runningApps_1.MENU_ANCHOR_GAP_PX);
    strict_1.default.ok(placed.left + placed.width <= 820 - runningApps_1.MENU_EDGE_PX);
});
(0, node_test_1.default)('landscape with no room beside the row falls back to under the button', () => {
    // A single 640-wide column in an 820-wide window: 90 px each side, less than the menu needs.
    const placed = (0, runningApps_1.menuPlacement)({
        window: { width: 820, height: 760 },
        insets: { top: 24, bottom: 20, left: 0, right: 0 },
        landscape: true,
        itemCount: 2,
        row: { x: 90, y: 300, width: 640, height: 58 },
        button: { x: 680, y: 308, width: 40, height: 40 }
    });
    strict_1.default.equal(placed.left, 90 + 640 - runningApps_1.MENU_WIDTH_PX);
    strict_1.default.equal(placed.top, 308 + 40 + runningApps_1.MENU_ANCHOR_GAP_PX);
    strict_1.default.ok(placed.left + runningApps_1.MENU_WIDTH_PX <= 90 + 640, 'it does not cover the row from the side');
});
(0, node_test_1.default)('tablet landscape: a left-column row opens to the right, a right-column row to the left', () => {
    const land = {
        window: { width: 1180, height: 820 },
        insets: { top: 24, bottom: 20, left: 0, right: 0 },
        landscape: true
    };
    const leftRow = (0, runningApps_1.menuPlacement)({
        ...land,
        itemCount: 2,
        row: { x: 240, y: 200, width: 340, height: 58 },
        button: { x: 530, y: 208, width: 40, height: 40 }
    });
    strict_1.default.equal(leftRow.left, 240 + 340 + runningApps_1.MENU_ANCHOR_GAP_PX);
    const rightRow = (0, runningApps_1.menuPlacement)({
        ...land,
        itemCount: 2,
        row: { x: 600, y: 200, width: 340, height: 58 },
        button: { x: 890, y: 208, width: 40, height: 40 }
    });
    strict_1.default.equal(rightRow.left, 600 - runningApps_1.MENU_ANCHOR_GAP_PX - runningApps_1.MENU_WIDTH_PX);
});
(0, node_test_1.default)('landscape: a wide row with room only on its left opens to the left', () => {
    const placed = (0, runningApps_1.menuPlacement)({
        window: { width: 1000, height: 700 },
        insets: { top: 0, bottom: 0, left: 0, right: 0 },
        landscape: true,
        itemCount: 2,
        row: { x: 300, y: 200, width: 690, height: 58 },
        button: { x: 940, y: 208, width: 40, height: 40 }
    });
    strict_1.default.equal(placed.left, 300 - runningApps_1.MENU_ANCHOR_GAP_PX - runningApps_1.MENU_WIDTH_PX);
});
