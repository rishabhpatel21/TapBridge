"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isGroupEnabled = exports.reduceControlsMessage = exports.dropObsState = exports.dropRunningState = exports.INITIAL_CONTROLS_STATE = exports.MAX_PLACE_RESULTS = void 0;
const systemActions_1 = require("./systemActions");
const mediaPlayers_1 = require("./mediaPlayers");
const runningApps_1 = require("./runningApps");
const screens_1 = require("./screens");
const placements_1 = require("./placements");
const sceneAnswers_1 = require("./sceneAnswers");
const obsState_1 = require("./obsState");
exports.MAX_PLACE_RESULTS = 24;
exports.INITIAL_CONTROLS_STATE = {
    enabled: null,
    volume: null,
    players: null,
    mediaPush: false,
    mediaArtwork: {},
    error: null,
    obs: null,
    obsError: null,
    obsErrorInfo: null,
    obsLastAction: null,
    runningManage: null,
    runningApps: null,
    runningScreens: null,
    screensIdentifyResult: null,
    runningResult: null,
    runningError: null,
    placeResults: [],
    launchAnswers: []
};
/** What a PC said about open apps belongs to that connection: forget it when it ends. */
const dropRunningState = (state) => state.runningManage === null &&
    state.runningApps === null &&
    state.runningScreens === null &&
    state.screensIdentifyResult === null &&
    state.runningResult === null &&
    state.runningError === null
    ? state
    : {
        ...state,
        runningManage: null,
        runningApps: null,
        runningScreens: null,
        screensIdentifyResult: null,
        runningResult: null,
        runningError: null
    };
exports.dropRunningState = dropRunningState;
/** Forgets what the last connection said about OBS. The next connection asks again. */
const dropObsState = (state) => state.obs === null &&
    state.obsError === null &&
    state.obsErrorInfo === null &&
    state.obsLastAction === null
    ? state
    : { ...state, obs: null, obsError: null, obsErrorInfo: null, obsLastAction: null };
exports.dropObsState = dropObsState;
const CONTROL_ERROR_CODES = [
    'action_disabled',
    'action_cooldown',
    'action_failed',
    'unsupported_platform',
    'player_not_found'
];
const clampLevel = (level) => Math.min(100, Math.max(0, Math.round(level)));
const parseReading = (payload) => ({
    level: typeof payload.level === 'number' && Number.isFinite(payload.level)
        ? clampLevel(payload.level)
        : null,
    muted: typeof payload.muted === 'boolean' ? payload.muted : null
});
/** Applies one server message to the controls state; other messages leave it unchanged. */
const reduceControlsMessage = (state, msg) => {
    if (msg.type === 'running') {
        const manage = (0, runningApps_1.parseManage)(msg.payload.manage);
        return (0, runningApps_1.sameManage)(manage, state.runningManage) ? state : { ...state, runningManage: manage };
    }
    if (msg.type === 'running.apps') {
        // The list answer names only `close`. What the PC said about screens before must stay.
        const screens = Array.isArray(msg.payload.screens) ? (0, screens_1.parseScreens)(msg.payload.screens) : null;
        const knowsScreens = screens !== null || state.runningManage?.screens === true;
        const move = typeof msg.payload.move === 'boolean' ? msg.payload.move : state.runningManage?.move;
        return {
            ...state,
            runningApps: (0, runningApps_1.parseRunningApps)(msg.payload.apps),
            runningScreens: screens ?? state.runningScreens,
            runningManage: {
                close: msg.payload.close === true,
                ...(knowsScreens ? { screens: true } : {}),
                ...(typeof move === 'boolean' ? { move } : {})
            },
            runningError: null
        };
    }
    if (msg.type === 'screens.identify.result') {
        const result = (0, screens_1.parseIdentifyResult)(msg.payload);
        return result ? { ...state, screensIdentifyResult: result } : state;
    }
    if (msg.type === 'status') {
        const { requestId, launchStatus } = msg.payload;
        if (!requestId || (launchStatus !== 'accepted' && launchStatus !== 'failed'))
            return state;
        return {
            ...state,
            launchAnswers: (0, sceneAnswers_1.addLaunchAnswer)(state.launchAnswers, requestId, launchStatus)
        };
    }
    // Only an error for one of our launches carries a request id; other errors are handled below.
    if (msg.type === 'error' && msg.payload.requestId) {
        return {
            ...state,
            launchAnswers: (0, sceneAnswers_1.addLaunchAnswer)(state.launchAnswers, msg.payload.requestId, 'failed')
        };
    }
    if (msg.type === 'place.result') {
        const result = (0, placements_1.parsePlaceResult)(msg.payload);
        if (!result)
            return state;
        const seq = (state.placeResults[state.placeResults.length - 1]?.seq ?? 0) + 1;
        return {
            ...state,
            placeResults: [...state.placeResults, { seq, info: result }].slice(-exports.MAX_PLACE_RESULTS)
        };
    }
    if (msg.type === 'running.result') {
        const result = (0, runningApps_1.parseRunningResult)(msg.payload);
        return result ? { ...state, runningResult: result } : state;
    }
    if (msg.type === 'error' && msg.payload.code === 'running_failed') {
        return { ...state, runningError: msg.payload.message };
    }
    if (msg.type === 'system_actions') {
        return { ...state, enabled: (0, systemActions_1.parseEnabledActions)(msg.payload.actions), error: null };
    }
    if (msg.type === 'volume.level') {
        return { ...state, volume: parseReading(msg.payload), error: null };
    }
    if (msg.type === 'media.players') {
        const resolved = (0, mediaPlayers_1.resolveArtwork)((0, mediaPlayers_1.parsePlayers)(msg.payload.players), state.mediaArtwork);
        return {
            ...state,
            players: resolved.players,
            mediaArtwork: resolved.cache,
            mediaPush: state.mediaPush || msg.payload.push === true,
            error: null
        };
    }
    if (msg.type === 'obs.state') {
        return { ...state, obs: (0, obsState_1.parseObsState)(msg.payload), obsError: null, obsErrorInfo: null };
    }
    if (msg.type === 'obs.result') {
        return {
            ...state,
            obsLastAction: { action: msg.payload.action, ok: true },
            obsError: null,
            obsErrorInfo: null
        };
    }
    if (msg.type === 'error' && (0, obsState_1.isObsErrorCode)(msg.payload.code)) {
        return {
            ...state,
            obsError: msg.payload.message,
            obsErrorInfo: { code: msg.payload.code ?? '', message: msg.payload.message }
        };
    }
    if (msg.type === 'error' && msg.payload.code && CONTROL_ERROR_CODES.includes(msg.payload.code)) {
        return { ...state, error: msg.payload.message };
    }
    return state;
};
exports.reduceControlsMessage = reduceControlsMessage;
const GROUP_PREFIX = {
    media: 'media.',
    volume: 'volume.',
    power: 'system.'
};
/** True when the PC allows at least one action of the group. False until the PC has answered. */
const isGroupEnabled = (enabled, group) => enabled !== null && enabled.some((action) => action.startsWith(GROUP_PREFIX[group]));
exports.isGroupEnabled = isGroupEnabled;
