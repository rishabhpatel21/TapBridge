"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const scanFrame_1 = require("../src/utils/scanFrame");
const pairingSteps_1 = require("../src/services/pairingSteps");
(0, node_test_1.default)('scrim rectangles surround the scan window without overlapping it', () => {
    const [top, bottom, left, right] = (0, scanFrame_1.computeScrimRects)(390, 844);
    const frameTop = Math.round(844 * 0.14);
    const frameLeft = Math.round((390 - scanFrame_1.SCAN_FRAME_SIZE_PX) / 2);
    strict_1.default.equal(top.height, frameTop);
    strict_1.default.equal(bottom.top, frameTop + scanFrame_1.SCAN_FRAME_SIZE_PX);
    strict_1.default.equal(bottom.top + bottom.height, 844);
    strict_1.default.equal(left.width, frameLeft);
    strict_1.default.equal(right.left, frameLeft + scanFrame_1.SCAN_FRAME_SIZE_PX);
    strict_1.default.equal(right.left + right.width, 390);
    strict_1.default.equal(left.height, scanFrame_1.SCAN_FRAME_SIZE_PX);
});
(0, node_test_1.default)('scrim covers the whole screen except the window', () => {
    const rects = (0, scanFrame_1.computeScrimRects)(412, 915);
    const area = rects.reduce((sum, r) => sum + r.width * r.height, 0);
    strict_1.default.equal(area, 412 * 915 - scanFrame_1.SCAN_FRAME_SIZE_PX * scanFrame_1.SCAN_FRAME_SIZE_PX);
});
(0, node_test_1.default)('scrim returns nothing for screens smaller than the window or bad numbers', () => {
    strict_1.default.deepEqual((0, scanFrame_1.computeScrimRects)(200, 800), []);
    strict_1.default.deepEqual((0, scanFrame_1.computeScrimRects)(390, 100), []);
    strict_1.default.deepEqual((0, scanFrame_1.computeScrimRects)(Number.NaN, 800), []);
    strict_1.default.deepEqual((0, scanFrame_1.computeScrimRects)(390, 844, 0), []);
});
(0, node_test_1.default)('pairing help lists three steps and a privacy note', () => {
    strict_1.default.equal(pairingSteps_1.PAIRING_HELP_STEPS.length, 3);
    strict_1.default.ok(pairingSteps_1.PAIRING_HELP_STEPS.every((s) => s.trim().length > 0));
    strict_1.default.match(pairingSteps_1.PAIRING_HELP_NOTE, /Wi-Fi/);
});
const scanFrame_2 = require("../src/utils/scanFrame");
(0, node_test_1.default)('phones keep the original scan window and no side card', () => {
    strict_1.default.deepEqual((0, scanFrame_2.scanFrame)(390, 844, false, false), {
        size: scanFrame_1.SCAN_FRAME_SIZE_PX,
        top: Math.round(844 * 0.14),
        left: Math.round((390 - scanFrame_1.SCAN_FRAME_SIZE_PX) / 2)
    });
    strict_1.default.equal((0, scanFrame_2.scanSheetRect)(390, false, false), null);
    strict_1.default.deepEqual((0, scanFrame_2.scrimRectsAround)(390, 844, (0, scanFrame_2.scanFrame)(390, 844, false, false)), (0, scanFrame_1.computeScrimRects)(390, 844));
});
(0, node_test_1.default)('tablet portrait centres a larger window with a capped, centred steps card', () => {
    const frame = (0, scanFrame_2.scanFrame)(820, 1180, true, false);
    strict_1.default.equal(frame.size, scanFrame_2.TABLET_SCAN_FRAME_SIZE_PX);
    strict_1.default.equal(frame.left * 2 + frame.size, 820);
    const sheet = (0, scanFrame_2.scanSheetRect)(820, true, false);
    strict_1.default.deepEqual(sheet, {
        placement: 'bottom',
        left: Math.round((820 - scanFrame_2.TABLET_SCAN_SHEET_MAX_WIDTH_PX) / 2),
        width: scanFrame_2.TABLET_SCAN_SHEET_MAX_WIDTH_PX
    });
});
(0, node_test_1.default)('tablet landscape puts the camera window left of the steps card', () => {
    const frame = (0, scanFrame_2.scanFrame)(1180, 820, true, true);
    const sheet = (0, scanFrame_2.scanSheetRect)(1180, true, true);
    strict_1.default.equal(sheet?.placement, 'side');
    strict_1.default.equal(sheet?.width, scanFrame_2.TABLET_SCAN_PANEL_WIDTH_PX);
    const cardLeft = 1180 - (sheet && 'right' in sheet ? sheet.right : 0) - scanFrame_2.TABLET_SCAN_PANEL_WIDTH_PX;
    strict_1.default.ok(frame.left + frame.size < cardLeft, 'window ends before the card starts');
    strict_1.default.ok(frame.left > 0);
    strict_1.default.equal(frame.top * 2 + frame.size, 820);
});
(0, node_test_1.default)('a narrow tablet window shrinks the scan window instead of overflowing', () => {
    const frame = (0, scanFrame_2.scanFrame)(600, 960, true, false);
    strict_1.default.ok(frame.size <= 600 - 96);
    strict_1.default.ok(frame.left >= 0);
    const landscape = (0, scanFrame_2.scanFrame)(960, 600, true, true);
    strict_1.default.ok(landscape.size >= 160 && landscape.top >= 0);
});
(0, node_test_1.default)('bad sizes fall back to the phone window and no card', () => {
    strict_1.default.equal((0, scanFrame_2.scanFrame)(0, 0, true, true).size, scanFrame_1.SCAN_FRAME_SIZE_PX);
    strict_1.default.equal((0, scanFrame_2.scanFrame)(Number.NaN, 800, true, false).size, scanFrame_1.SCAN_FRAME_SIZE_PX);
    strict_1.default.equal((0, scanFrame_2.scanSheetRect)(0, true, false), null);
    strict_1.default.deepEqual((0, scanFrame_2.scrimRectsAround)(820, 1180, { top: Number.NaN, left: 0, size: 340 }), []);
    strict_1.default.deepEqual((0, scanFrame_2.scrimRectsAround)(300, 1180, { top: 10, left: 0, size: 340 }), []);
});
(0, node_test_1.default)('scrim around a tablet window covers everything but the window', () => {
    const frame = (0, scanFrame_2.scanFrame)(1180, 820, true, true);
    const area = (0, scanFrame_2.scrimRectsAround)(1180, 820, frame).reduce((sum, r) => sum + r.width * r.height, 0);
    strict_1.default.equal(area, 1180 * 820 - frame.size * frame.size);
});
