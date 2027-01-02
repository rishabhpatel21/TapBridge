"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const controlsState_1 = require("../src/services/controlsState");
const volumeSlider_1 = require("../src/services/volumeSlider");
const systemActions_1 = require("../src/services/systemActions");
(0, node_test_1.default)('the PC action list is filtered to known actions and clears the error', () => {
    const withError = { ...controlsState_1.INITIAL_CONTROLS_STATE, error: 'old' };
    const next = (0, controlsState_1.reduceControlsMessage)(withError, {
        type: 'system_actions',
        payload: { actions: ['media.next', 'volume.up', 'rm -rf'] }
    });
    strict_1.default.deepEqual(next.enabled, ['media.next', 'volume.up']);
    strict_1.default.equal(next.error, null);
});
(0, node_test_1.default)('volume level messages are clamped and keep unknown values null', () => {
    const high = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'volume.level',
        payload: { level: 250, muted: false }
    });
    strict_1.default.deepEqual(high.volume, { level: 100, muted: false });
    const unknown = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'volume.level',
        payload: { level: null, muted: null }
    });
    strict_1.default.deepEqual(unknown.volume, { level: null, muted: null });
    const bad = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'volume.level',
        payload: { level: Number.NaN, muted: 'yes' }
    });
    strict_1.default.deepEqual(bad.volume, { level: null, muted: null });
});
(0, node_test_1.default)('only control errors become a notice, other errors are ignored', () => {
    const control = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'error',
        payload: { code: 'action_disabled', message: 'This action is turned off on the PC' }
    });
    strict_1.default.equal(control.error, 'This action is turned off on the PC');
    const other = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'error',
        payload: { code: 'launcher_rejected', message: 'nope' }
    });
    strict_1.default.equal(other, controlsState_1.INITIAL_CONTROLS_STATE);
    const uncoded = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'error',
        payload: { message: 'Failed to list apps' }
    });
    strict_1.default.equal(uncoded, controlsState_1.INITIAL_CONTROLS_STATE);
});
(0, node_test_1.default)('unrelated messages leave the state object untouched', () => {
    const state = { ...controlsState_1.INITIAL_CONTROLS_STATE };
    strict_1.default.equal((0, controlsState_1.reduceControlsMessage)(state, { type: 'pong', payload: { ts: 1 } }), state);
});
(0, node_test_1.default)('groups are disabled until the PC answers and follow the list afterwards', () => {
    strict_1.default.equal((0, controlsState_1.isGroupEnabled)(null, 'media'), false);
    strict_1.default.equal((0, controlsState_1.isGroupEnabled)([], 'volume'), false);
    strict_1.default.equal((0, controlsState_1.isGroupEnabled)(['media.next', 'volume.up'], 'media'), true);
    strict_1.default.equal((0, controlsState_1.isGroupEnabled)(['media.next', 'volume.up'], 'power'), false);
    strict_1.default.equal((0, controlsState_1.isGroupEnabled)(['system.lock'], 'power'), true);
});
(0, node_test_1.default)('slider position maps to a level and clamps outside the track', () => {
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(0, 200), 0);
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(100, 200), 50);
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(200, 200), 100);
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(-40, 200), 0);
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(999, 200), 100);
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(10, 0), 0);
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(Number.NaN, 200), 0);
});
(0, node_test_1.default)('dragging sends at most one volume change per interval', () => {
    strict_1.default.equal((0, volumeSlider_1.shouldSendVolume)(1000, 0), true);
    strict_1.default.equal((0, volumeSlider_1.shouldSendVolume)(1000 + volumeSlider_1.VOLUME_SEND_INTERVAL_MS - 1, 1000), false);
    strict_1.default.equal((0, volumeSlider_1.shouldSendVolume)(1000 + volumeSlider_1.VOLUME_SEND_INTERVAL_MS, 1000), true);
});
(0, node_test_1.default)('power confirmations name the PC and the action', () => {
    const lock = (0, systemActions_1.powerConfirmCopy)('system.lock', 'Living Room PC');
    strict_1.default.equal(lock.confirmLabel, 'Lock PC');
    strict_1.default.match(lock.body, /Living Room PC will lock/);
    const sleep = (0, systemActions_1.powerConfirmCopy)('system.sleep', '  ');
    strict_1.default.equal(sleep.confirmLabel, 'Sleep PC');
    strict_1.default.match(sleep.body, /^This PC will go to sleep/);
});
(0, node_test_1.default)('a slider position can be turned into a finer scale than 100', () => {
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(100, 200, 1000), 500);
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(200, 200, 1000), 1000);
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(-5, 200, 1000), 0);
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(1, 3, 1000), 333);
    strict_1.default.equal((0, volumeSlider_1.levelFromPosition)(100, 200), 50);
});
(0, node_test_1.default)('launch answers with a request id are kept in order, other answers are not', () => {
    let state = controlsState_1.INITIAL_CONTROLS_STATE;
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'status',
        payload: { ok: true, launchStatus: 'accepted', requestId: 'r1' }
    });
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'status',
        payload: { ok: true, launchStatus: 'accepted' }
    });
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'status',
        payload: { ok: true, launchStatus: 'unknown', requestId: 'r2' }
    });
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'error',
        payload: { code: 'launcher_rejected', message: 'No', requestId: 'r3' }
    });
    state = (0, controlsState_1.reduceControlsMessage)(state, { type: 'error', payload: { message: 'no id' } });
    strict_1.default.deepEqual(state.launchAnswers.map((entry) => [entry.seq, entry.requestId, entry.outcome]), [
        [1, 'r1', 'accepted'],
        [2, 'r3', 'failed']
    ]);
});
