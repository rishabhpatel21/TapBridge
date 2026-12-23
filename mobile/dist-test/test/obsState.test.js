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
    inputs: [{ name: 'Mic', muted: true }],
    streamMs: 61_000,
    recordMs: null,
    recordPaused: false,
    virtualCam: true,
    replayBuffer: false,
    micInput: 'Mic'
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
        inputs: [{ name: 'Mic', muted: false }],
        streamMs: null,
        recordMs: null,
        recordPaused: false,
        virtualCam: null,
        replayBuffer: null,
        micInput: null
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
(0, node_test_1.default)('a missing or malformed new field is read as null, never guessed', () => {
    const base = { available: true, streaming: true, recording: true };
    const parsed = (0, obsState_1.parseObsState)({
        ...base,
        streamMs: -1,
        recordMs: 'soon',
        recordPaused: 'yes',
        virtualCam: 1,
        replayBuffer: 'on',
        micInput: ''
    });
    strict_1.default.equal(parsed?.streamMs, null);
    strict_1.default.equal(parsed?.recordMs, null);
    strict_1.default.equal(parsed?.recordPaused, false);
    strict_1.default.equal(parsed?.virtualCam, null);
    strict_1.default.equal(parsed?.replayBuffer, null);
    strict_1.default.equal(parsed?.micInput, null);
    const old = (0, obsState_1.parseObsState)(base);
    strict_1.default.equal(old?.streamMs, null);
    strict_1.default.equal(old?.virtualCam, null);
    strict_1.default.equal(old?.micInput, null);
    strict_1.default.equal((0, obsState_1.parseObsState)({ ...base, streamMs: Number.NaN })?.streamMs, null);
    strict_1.default.equal((0, obsState_1.parseObsState)({ ...base, streamMs: Infinity })?.streamMs, null);
});
(0, node_test_1.default)('valid new fields are kept', () => {
    const parsed = (0, obsState_1.parseObsState)({
        available: true,
        streamMs: 1500.7,
        recordMs: 0,
        recordPaused: true,
        virtualCam: false,
        replayBuffer: true,
        micInput: 'Mic'
    });
    strict_1.default.equal(parsed?.streamMs, 1500);
    strict_1.default.equal(parsed?.recordMs, 0);
    strict_1.default.equal(parsed?.recordPaused, true);
    strict_1.default.equal(parsed?.virtualCam, false);
    strict_1.default.equal(parsed?.replayBuffer, true);
    strict_1.default.equal(parsed?.micInput, 'Mic');
});
(0, node_test_1.default)('each OBS error keeps its code, as a new value every time', () => {
    const error = (code) => ({ type: 'error', payload: { code, message: 'Nope' } });
    const first = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, error('obs_unconfirmed'));
    strict_1.default.deepEqual(first.obsErrorInfo, { code: 'obs_unconfirmed', message: 'Nope' });
    const second = (0, controlsState_1.reduceControlsMessage)(first, error('obs_unconfirmed'));
    strict_1.default.notEqual(second.obsErrorInfo, first.obsErrorInfo);
    const cleared = (0, controlsState_1.reduceControlsMessage)(second, { type: 'obs.state', payload: live });
    strict_1.default.equal(cleared.obsErrorInfo, null);
});
(0, node_test_1.default)('leaving the connection drops everything known about OBS and nothing else', () => {
    const connected = {
        ...controlsState_1.INITIAL_CONTROLS_STATE,
        enabled: [],
        obs: live,
        obsError: 'x',
        obsErrorInfo: { code: 'obs_failed', message: 'x' },
        obsLastAction: { action: 'replay.save', ok: true }
    };
    const dropped = (0, controlsState_1.dropObsState)(connected);
    strict_1.default.equal(dropped.obs, null);
    strict_1.default.equal(dropped.obsError, null);
    strict_1.default.equal(dropped.obsErrorInfo, null);
    strict_1.default.equal(dropped.obsLastAction, null);
    strict_1.default.deepEqual(dropped.enabled, []);
    strict_1.default.equal((0, controlsState_1.dropObsState)(controlsState_1.INITIAL_CONTROLS_STATE), controlsState_1.INITIAL_CONTROLS_STATE);
});
(0, node_test_1.default)('a PC that reports volumes is told apart from one that does not, and from one that could not read', () => {
    const withDb = (0, obsState_1.parseObsState)({
        ...live,
        inputs: [
            { name: 'Mic', muted: false, volumeDb: -4.5 },
            { name: 'Desktop', muted: true, volumeDb: null },
            { name: 'Loud', muted: false, volumeDb: 3.2 },
            { name: 'Odd', muted: false, volumeDb: 'loud' },
            { name: 'Inf', muted: false, volumeDb: -Infinity }
        ]
    });
    strict_1.default.deepEqual(withDb?.inputs.map((input) => input.volumeDb), [-4.5, null, 3.2, null, null]);
    strict_1.default.equal(withDb ? (0, obsState_1.hasMixer)(withDb) : false, true);
    const older = (0, obsState_1.parseObsState)({ ...live, inputs: [{ name: 'Mic', muted: true }] });
    strict_1.default.equal(older?.inputs[0].volumeDb, undefined);
    strict_1.default.equal('volumeDb' in (older?.inputs[0] ?? {}), false);
    strict_1.default.equal(older ? (0, obsState_1.hasMixer)(older) : true, false);
    const unreadable = (0, obsState_1.parseObsState)({
        ...live,
        inputs: [{ name: 'Mic', muted: true, volumeDb: null }]
    });
    strict_1.default.equal(unreadable?.inputs[0].volumeDb, null);
    strict_1.default.equal(unreadable ? (0, obsState_1.hasMixer)(unreadable) : false, true);
    const none = (0, obsState_1.parseObsState)({ ...live, inputs: [] });
    strict_1.default.equal(none ? (0, obsState_1.hasMixer)(none) : true, false);
});
