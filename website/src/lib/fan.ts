export interface FanPose {
  /** Signed distance from the active card, in cards. Negative is left. */
  offset: number;
  /** Horizontal shift as a multiple of the card step. */
  x: number;
  rotateDeg: number;
  scale: number;
  zIndex: number;
  opacity: number;
  /** Absolute distance from the active card, in cards. */
  distance: number;
  blurPx: number;
}

const ROTATE_PER_STEP_DEG = 7;
const SCALE_LOSS_PER_STEP = 0.1;
const OPACITY_LOSS_PER_STEP = 0.2;
const MIN_OPACITY = 0.35;
const BLUR_PER_STEP_PX = 1.2;
const EDGE_FADE_CARDS = 0.5;

function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Shortest signed distance from `active` to `index` on a ring of `count` cards.
 * `active` may be fractional (mid-drag), so the result is continuous and wraps at +-count/2.
 */
export function ringOffset(index: number, active: number, count: number): number {
  if (count <= 0) return 0;
  const half = count / 2;
  const shifted = (((index - active + half) % count) + count) % count;
  return shifted - half;
}

/** Pose of one card in the fanned stack. The active card (offset 0) is flat and in front. */
export function fanPose(index: number, active: number, count: number): FanPose {
  const offset = ringOffset(index, active, count);
  const distance = Math.abs(offset);
  // Cards fade out as they reach the far edge of the ring, so wrapping around is never visible.
  const edgeFade = clampRange((count / 2 - distance) / EDGE_FADE_CARDS, 0, 1);
  return {
    offset,
    x: offset,
    rotateDeg: offset * ROTATE_PER_STEP_DEG,
    scale: 1 - distance * SCALE_LOSS_PER_STEP,
    zIndex: Math.round(count - distance),
    opacity: Math.max(MIN_OPACITY, 1 - distance * OPACITY_LOSS_PER_STEP) * edgeFade,
    distance,
    blurPx: distance * BLUR_PER_STEP_PX
  };
}

export function wrapIndex(index: number, count: number): number {
  return ((index % count) + count) % count;
}

/** Clamp a value into [-1, 1]. */
export function clampUnit(value: number): number {
  return Math.min(1, Math.max(-1, value));
}

/** Pointer position inside a rect as -1..1 on each axis, 0 at the centre. */
export function pointerOffset(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): { x: number; y: number } {
  if (rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
  return {
    x: clampUnit(((clientX - rect.left) / rect.width) * 2 - 1),
    y: clampUnit(((clientY - rect.top) / rect.height) * 2 - 1)
  };
}

/** 0 until the section top reaches `startRatio` of the viewport, 1 once it reaches `endRatio`. */
export function scrollProgress(
  rectTop: number,
  viewportHeight: number,
  startRatio = 0.9,
  endRatio = 0.5
): number {
  if (viewportHeight <= 0) return 1;
  const span = (startRatio - endRatio) * viewportHeight;
  const progress = (startRatio * viewportHeight - rectTop) / span;
  return Math.min(1, Math.max(0, progress));
}

/** Which way a horizontal swipe or wheel moves the deck, or 0 if too small. */
export function swipeStep(deltaX: number, thresholdPx: number): -1 | 0 | 1 {
  if (Math.abs(deltaX) < thresholdPx) return 0;
  return deltaX < 0 ? 1 : -1;
}

/** One easing step toward `target`; snaps exactly once it is within `epsilon`. */
export function easeToward(
  current: number,
  target: number,
  factor: number,
  epsilon = 0.001
): number {
  const delta = target - current;
  if (Math.abs(delta) < epsilon) return target;
  return current + delta * factor;
}
