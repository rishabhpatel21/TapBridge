"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const motion_1 = require("../src/theme/motion");
(0, node_test_1.default)('durations pass through normally and collapse to 0 under reduced motion', () => {
    strict_1.default.equal((0, motion_1.motionDuration)(motion_1.ENTER_MS, false), motion_1.ENTER_MS);
    strict_1.default.equal((0, motion_1.motionDuration)(motion_1.ENTER_MS, true), 0);
});
(0, node_test_1.default)('invalid durations become 0 instead of NaN or negative times', () => {
    strict_1.default.equal((0, motion_1.motionDuration)(Number.NaN, false), 0);
    strict_1.default.equal((0, motion_1.motionDuration)(-5, false), 0);
    strict_1.default.equal((0, motion_1.motionDuration)(Infinity, false), 0);
});
(0, node_test_1.default)('reduced motion allows no loops and no shake', () => {
    strict_1.default.equal((0, motion_1.allowsLoops)(true), false);
    strict_1.default.equal((0, motion_1.allowsShake)(true), false);
    strict_1.default.equal((0, motion_1.allowsLoops)(false), true);
    strict_1.default.equal((0, motion_1.allowsShake)(false), true);
    strict_1.default.deepEqual((0, motion_1.shakeOffsets)(true), []);
});
(0, node_test_1.default)('a shake swings both ways, shrinks and ends at rest', () => {
    const offsets = (0, motion_1.shakeOffsets)(false);
    strict_1.default.equal(offsets.length, motion_1.SHAKE_SWINGS * 2 + 1);
    strict_1.default.equal(offsets[offsets.length - 1], 0);
    strict_1.default.ok(offsets[0] > 0 && offsets[1] < 0);
    strict_1.default.ok(Math.abs(offsets[offsets.length - 2]) < Math.abs(offsets[0]));
});
(0, node_test_1.default)('stagger delays step by item and are all 0 under reduced motion', () => {
    strict_1.default.equal((0, motion_1.staggerDelay)(0, false), 0);
    strict_1.default.equal((0, motion_1.staggerDelay)(2, false), 2 * motion_1.STAGGER_MS);
    strict_1.default.equal((0, motion_1.staggerDelay)(2, true), 0);
    strict_1.default.equal((0, motion_1.staggerDelay)(-1, false), 0);
    strict_1.default.equal((0, motion_1.staggerDelay)(Number.NaN, false), 0);
});
const motion_2 = require("../src/theme/motion");
(0, node_test_1.default)('tiles stagger 30 ms apart and the delay stops growing at the 12th tile', () => {
    strict_1.default.equal(motion_2.ITEM_STAGGER_MS, 30);
    strict_1.default.equal((0, motion_2.itemStaggerDelay)(0, false), 0);
    strict_1.default.equal((0, motion_2.itemStaggerDelay)(1, false), 30);
    strict_1.default.equal((0, motion_2.itemStaggerDelay)(motion_2.ITEM_STAGGER_CAP - 1, false), 330);
    strict_1.default.equal((0, motion_2.itemStaggerDelay)(motion_2.ITEM_STAGGER_CAP, false), 330);
    strict_1.default.equal((0, motion_2.itemStaggerDelay)(500, false), 330);
});
(0, node_test_1.default)('no stagger under reduced motion or for a bad index', () => {
    strict_1.default.equal((0, motion_2.itemStaggerDelay)(5, true), 0);
    strict_1.default.equal((0, motion_2.itemStaggerDelay)(-1, false), 0);
    strict_1.default.equal((0, motion_2.itemStaggerDelay)(Number.NaN, false), 0);
});
(0, node_test_1.default)('the connection dot pulses while connecting, is solid when connected, and fades to lost', () => {
    strict_1.default.equal((0, motion_2.dotModeFor)('connecting'), 'pulse');
    strict_1.default.equal((0, motion_2.dotModeFor)('connected'), 'solid');
    strict_1.default.equal((0, motion_2.dotModeFor)('disconnected'), 'lost');
    strict_1.default.equal((0, motion_2.dotModeFor)('error'), 'lost');
    strict_1.default.ok(motion_2.DOT_PULSE_MS > 0);
});
(0, node_test_1.default)('toggleTarget maps on and off to 1 and 0', () => {
    strict_1.default.equal((0, motion_2.toggleTarget)(true), 1);
    strict_1.default.equal((0, motion_2.toggleTarget)(false), 0);
});
(0, node_test_1.default)('the slider thumb grows only while it is held', async () => {
    const { thumbScaleFor, THUMB_SCALE_DRAG } = await Promise.resolve().then(() => __importStar(require('../src/theme/motion')));
    strict_1.default.equal(thumbScaleFor(true), THUMB_SCALE_DRAG);
    strict_1.default.equal(thumbScaleFor(false), 1);
});
(0, node_test_1.default)('tablets show sheets as centred dialogs and phones keep them as sheets', async () => {
    const { modalPresentation } = await Promise.resolve().then(() => __importStar(require('../src/theme/motion')));
    strict_1.default.equal(modalPresentation('sheet', true), 'center');
    strict_1.default.equal(modalPresentation('sheet', false), 'sheet');
    strict_1.default.equal(modalPresentation('center', false), 'center');
    strict_1.default.equal(modalPresentation('center', true), 'center');
});
(0, node_test_1.default)('the play and pause glyphs map to 0 and 1', async () => {
    const { playPauseProgress } = await Promise.resolve().then(() => __importStar(require('../src/theme/motion')));
    strict_1.default.equal(playPauseProgress(true), 1);
    strict_1.default.equal(playPauseProgress(false), 0);
});
