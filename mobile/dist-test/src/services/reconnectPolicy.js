"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.shouldResumeOnForeground = exports.reconnectDelayMs = exports.RECONNECT_MAX_DELAY_MS = exports.RECONNECT_BASE_DELAY_MS = void 0;
exports.RECONNECT_BASE_DELAY_MS = 1_000;
exports.RECONNECT_MAX_DELAY_MS = 8_000;
/** Exponential backoff for the given zero-based attempt, capped at the maximum. */
const reconnectDelayMs = (attempt) => {
    const safeAttempt = Number.isFinite(attempt) && attempt > 0 ? Math.floor(attempt) : 0;
    return Math.min(exports.RECONNECT_BASE_DELAY_MS * Math.pow(2, safeAttempt), exports.RECONNECT_MAX_DELAY_MS);
};
exports.reconnectDelayMs = reconnectDelayMs;
/**
 * True when the app just came back to the foreground and a wanted connection
 * is not currently authenticated, so a pending backoff should be skipped.
 */
const shouldResumeOnForeground = (state) => {
    const cameToForeground = state.appState === 'active' && state.previousAppState !== 'active';
    return cameToForeground && state.wantsConnection && !state.authenticated;
};
exports.shouldResumeOnForeground = shouldResumeOnForeground;
