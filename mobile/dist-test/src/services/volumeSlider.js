"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.gesturePageX = exports.markMeasured = exports.moveGesture = exports.startGesture = exports.isHorizontalDrag = exports.DRAG_CLAIM_DISTANCE_PX = exports.shouldSendVolume = exports.levelFromPosition = exports.VOLUME_SEND_INTERVAL_MS = void 0;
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
/** A finger must move more than this sideways before the mixer slider takes the touch. */
exports.DRAG_CLAIM_DISTANCE_PX = 6;
/**
 * True when a touch has become a sideways drag: further than the claim distance and more sideways
 * than up or down. A vertical swipe stays with the list, a plain tap never qualifies.
 */
const isHorizontalDrag = (dx, dy) => {
    if (!Number.isFinite(dx) || !Number.isFinite(dy))
        return false;
    return Math.abs(dx) > exports.DRAG_CLAIM_DISTANCE_PX && Math.abs(dx) > Math.abs(dy);
};
exports.isHorizontalDrag = isHorizontalDrag;
const startGesture = (id, pageX) => ({
    id,
    measured: false,
    pageX
});
exports.startGesture = startGesture;
/** Remembers the newest finger position. */
const moveGesture = (gesture, pageX) => ({
    ...gesture,
    pageX
});
exports.moveGesture = moveGesture;
const markMeasured = (gesture) => ({
    ...gesture,
    measured: true
});
exports.markMeasured = markMeasured;
/** Where to put the level now, or null while there is nothing trustworthy to use. */
const gesturePageX = (gesture) => gesture !== null && gesture.measured ? gesture.pageX : null;
exports.gesturePageX = gesturePageX;
