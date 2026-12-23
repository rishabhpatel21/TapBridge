export const VOLUME_SEND_INTERVAL_MS = 250;

/** Converts a touch position on the slider track into a level from 0 to `max` (100 by default). */
export const levelFromPosition = (x: number, trackWidth: number, max = 100): number => {
  if (!Number.isFinite(x) || !Number.isFinite(trackWidth) || trackWidth <= 0) return 0;
  const ratio = Math.min(1, Math.max(0, x / trackWidth));
  return Math.round(ratio * max);
};

/** While dragging, send at most one change per interval so the PC is not flooded. */
export const shouldSendVolume = (
  nowMs: number,
  lastSentMs: number,
  intervalMs: number = VOLUME_SEND_INTERVAL_MS
): boolean => nowMs - lastSentMs >= intervalMs;

/** A finger must move more than this sideways before the mixer slider takes the touch. */
export const DRAG_CLAIM_DISTANCE_PX = 6;

/**
 * True when a touch has become a sideways drag: further than the claim distance and more sideways
 * than up or down. A vertical swipe stays with the list, a plain tap never qualifies.
 */
export const isHorizontalDrag = (dx: number, dy: number): boolean => {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return false;
  return Math.abs(dx) > DRAG_CLAIM_DISTANCE_PX && Math.abs(dx) > Math.abs(dy);
};

/**
 * One touch gesture. The slider needs the track's position on screen, which is measured
 * asynchronously after the touch starts; until this gesture's own measurement has answered, its
 * moves must not set a level (the track position would still be a guess).
 */
export type DragGesture = { id: number; measured: boolean; pageX: number };

export const startGesture = (id: number, pageX: number): DragGesture => ({
  id,
  measured: false,
  pageX
});

/** Remembers the newest finger position. */
export const moveGesture = (gesture: DragGesture, pageX: number): DragGesture => ({
  ...gesture,
  pageX
});

export const markMeasured = (gesture: DragGesture): DragGesture => ({
  ...gesture,
  measured: true
});

/** Where to put the level now, or null while there is nothing trustworthy to use. */
export const gesturePageX = (gesture: DragGesture | null): number | null =>
  gesture !== null && gesture.measured ? gesture.pageX : null;
