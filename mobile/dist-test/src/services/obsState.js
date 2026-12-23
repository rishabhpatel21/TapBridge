"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.errorEndsAppsLoading = exports.isObsErrorCode = exports.hasMixer = exports.parseObsState = void 0;
const REASONS = ['disabled', 'not_running', 'auth_failed'];
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isName = (value) => typeof value === 'string' && value.length > 0;
const readMs = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
/** A finite level, or null for anything else. The caller decides what a missing field means. */
const readDb = (value) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const readFlag = (value) => (typeof value === 'boolean' ? value : null);
/** Reads the PC's OBS state, dropping malformed entries. Null when it is not usable at all. */
const parseObsState = (payload) => {
    if (!isObject(payload) || typeof payload.available !== 'boolean')
        return null;
    const scenes = Array.isArray(payload.scenes) ? payload.scenes.filter(isName) : [];
    const inputs = (Array.isArray(payload.inputs) ? payload.inputs : [])
        .filter((input) => isObject(input) && isName(input.name))
        .map((input) => ({
        name: input.name,
        muted: input.muted === true,
        // A missing field stays missing: it tells an older PC from one that could not read it.
        ...('volumeDb' in input ? { volumeDb: readDb(input.volumeDb) } : {})
    }));
    return {
        available: payload.available,
        ...(REASONS.includes(payload.reason) ? { reason: payload.reason } : {}),
        streaming: payload.streaming === true,
        recording: payload.recording === true,
        currentScene: isName(payload.currentScene) ? payload.currentScene : '',
        scenes,
        inputs,
        streamMs: readMs(payload.streamMs),
        recordMs: readMs(payload.recordMs),
        recordPaused: payload.recordPaused === true,
        virtualCam: readFlag(payload.virtualCam),
        replayBuffer: readFlag(payload.replayBuffer),
        micInput: isName(payload.micInput) ? payload.micInput : null
    };
};
exports.parseObsState = parseObsState;
/**
 * Whether this PC can set volumes. An older PC sends no volumeDb, and it drops a phone after 5
 * messages it does not know, so nothing volume related is shown or sent for it.
 */
const hasMixer = (state) => state.inputs.some((input) => input.volumeDb !== undefined);
exports.hasMixer = hasMixer;
const OBS_ERROR_PREFIX = 'obs_';
/** Errors from OBS requests carry an `obs_` code. */
const isObsErrorCode = (code) => typeof code === 'string' && code.startsWith(OBS_ERROR_PREFIX);
exports.isObsErrorCode = isObsErrorCode;
/** An OBS error must not end the app list loading or become the app list's error. */
const errorEndsAppsLoading = (code) => !(0, exports.isObsErrorCode)(code);
exports.errorEndsAppsLoading = errorEndsAppsLoading;
