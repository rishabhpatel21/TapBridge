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
