"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.shouldSendVolume = exports.levelFromPosition = exports.VOLUME_SEND_INTERVAL_MS = void 0;
exports.VOLUME_SEND_INTERVAL_MS = 250;
/** Converts a touch position on the slider track into a volume level from 0 to 100. */
const levelFromPosition = (x, trackWidth) => {
    if (!Number.isFinite(x) || !Number.isFinite(trackWidth) || trackWidth <= 0)
        return 0;
    const ratio = Math.min(1, Math.max(0, x / trackWidth));
    return Math.round(ratio * 100);
};
exports.levelFromPosition = levelFromPosition;
/** While dragging, send at most one change per interval so the PC is not flooded. */
const shouldSendVolume = (nowMs, lastSentMs, intervalMs = exports.VOLUME_SEND_INTERVAL_MS) => nowMs - lastSentMs >= intervalMs;
exports.shouldSendVolume = shouldSendVolume;
