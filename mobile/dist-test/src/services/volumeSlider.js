"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.shouldSendVolume = exports.levelFromPosition = exports.VOLUME_SEND_INTERVAL_MS = void 0;
exports.VOLUME_SEND_INTERVAL_MS = 250;
/** Converts a touch position on the slider track into a level from 0 to `max` (100 by default). */
const levelFromPosition = (x, trackWidth, max = 100) => {
    if (!Number.isFinite(x) || !Number.isFinite(trackWidth) || trackWidth <= 0)
        return 0;
    const ratio = Math.min(1, Math.max(0, x / trackWidth));
    return Math.round(ratio * max);
};
exports.levelFromPosition = levelFromPosition;
/** While dragging, send at most one change per interval so the PC is not flooded. */
const shouldSendVolume = (nowMs, lastSentMs, intervalMs = exports.VOLUME_SEND_INTERVAL_MS) => nowMs - lastSentMs >= intervalMs;
exports.shouldSendVolume = shouldSendVolume;
