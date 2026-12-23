"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const controlsState_1 = require("../src/services/controlsState");
const obsState_1 = require("../src/services/obsState");
const live = {
    available: true,
    streaming: true,
    recording: false,
    currentScene: 'Game',
    scenes: ['Game', 'Break'],
    inputs: [{ name: 'Mic', muted: true }]
};
(0, node_test_1.default)('an OBS state from the PC is stored and clears the last OBS error', () => {
    const next = (0, controlsState_1.reduceControlsMessage)({ ...controlsState_1.INITIAL_CONTROLS_STATE, obsError: 'old' }, { type: 'obs.state', payload: live });
    strict_1.default.deepEqual(next.obs, live);
    strict_1.default.equal(next.obsError, null);
});
(0, node_test_1.default)('malformed OBS states are cleaned or refused', () => {
    strict_1.default.equal((0, obsState_1.parseObsState)(null), null);
    strict_1.default.equal((0, obsState_1.parseObsState)({ streaming: true }), null);
    strict_1.default.deepEqual((0, obsState_1.parseObsState)({
        available: false,
        reason: 'made_up',
        streaming: 'yes',
        currentScene: 5,
        scenes: ['Game', 7, ''],
        inputs: [{ name: 'Mic', muted: 'no' }, { muted: true }, null]
    }), {
        available: false,
        streaming: false,
        recording: false,
        currentScene: '',
        scenes: ['Game'],
        inputs: [{ name: 'Mic', muted: false }]
    });
    strict_1.default.equal((0, obsState_1.parseObsState)({ available: false, reason: 'disabled' })?.reason, 'disabled');
});
(0, node_test_1.default)('OBS errors stay apart from the media and volume notice', () => {
    const next = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'error',
        payload: { code: 'obs_cooldown', message: 'Please wait a moment and try again' }
    });
    strict_1.default.equal(next.obsError, 'Please wait a moment and try again');
    strict_1.default.equal(next.error, null);
});
(0, node_test_1.default)('a confirmed OBS action is stored as the last action and clears the OBS error', () => {
    strict_1.default.equal(controlsState_1.INITIAL_CONTROLS_STATE.obsLastAction, null);
    const next = (0, controlsState_1.reduceControlsMessage)({ ...controlsState_1.INITIAL_CONTROLS_STATE, obsError: 'old' }, { type: 'obs.result', payload: { action: 'replay.save', ok: true } });
    strict_1.default.deepEqual(next.obsLastAction, { action: 'replay.save', ok: true });
    strict_1.default.equal(next.obsError, null);
});
(0, node_test_1.default)('OBS errors are told apart from errors that belong to the app list', () => {
    strict_1.default.equal((0, obsState_1.isObsErrorCode)('obs_unknown_target'), true);
    strict_1.default.equal((0, obsState_1.isObsErrorCode)('obs_failed'), true);
    strict_1.default.equal((0, obsState_1.isObsErrorCode)('launch_failed'), false);
    strict_1.default.equal((0, obsState_1.isObsErrorCode)(undefined), false);
    strict_1.default.equal((0, obsState_1.errorEndsAppsLoading)('obs_not_running'), false);
    strict_1.default.equal((0, obsState_1.errorEndsAppsLoading)('launch_failed'), true);
    strict_1.default.equal((0, obsState_1.errorEndsAppsLoading)(undefined), true);
});
