"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseObsState = void 0;
const REASONS = ['disabled', 'not_running', 'auth_failed'];
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isName = (value) => typeof value === 'string' && value.length > 0;
/** Reads the PC's OBS state, dropping malformed entries. Null when it is not usable at all. */
const parseObsState = (payload) => {
    if (!isObject(payload) || typeof payload.available !== 'boolean')
        return null;
    const scenes = Array.isArray(payload.scenes) ? payload.scenes.filter(isName) : [];
    const inputs = (Array.isArray(payload.inputs) ? payload.inputs : [])
        .filter((input) => isObject(input) && isName(input.name))
        .map((input) => ({ name: input.name, muted: input.muted === true }));
    return {
        available: payload.available,
        ...(REASONS.includes(payload.reason) ? { reason: payload.reason } : {}),
        streaming: payload.streaming === true,
        recording: payload.recording === true,
        currentScene: isName(payload.currentScene) ? payload.currentScene : '',
        scenes,
        inputs
    };
};
exports.parseObsState = parseObsState;
