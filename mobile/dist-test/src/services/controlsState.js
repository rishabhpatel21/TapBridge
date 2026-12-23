"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isGroupEnabled = exports.reduceControlsMessage = exports.dropObsState = exports.INITIAL_CONTROLS_STATE = void 0;
const systemActions_1 = require("./systemActions");
const mediaPlayers_1 = require("./mediaPlayers");
const obsState_1 = require("./obsState");
exports.INITIAL_CONTROLS_STATE = {
    enabled: null,
    volume: null,
    players: null,
    error: null,
    obs: null,
    obsError: null,
    obsErrorInfo: null,
    obsLastAction: null
};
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
    if (msg.type === 'system_actions') {
        return { ...state, enabled: (0, systemActions_1.parseEnabledActions)(msg.payload.actions), error: null };
    }
    if (msg.type === 'volume.level') {
        return { ...state, volume: parseReading(msg.payload), error: null };
    }
    if (msg.type === 'media.players') {
        return { ...state, players: (0, mediaPlayers_1.parsePlayers)(msg.payload.players), error: null };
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
