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
