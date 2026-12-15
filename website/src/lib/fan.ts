export interface FanPose {
  /** Signed distance from the active card, in cards. Negative is left. */
  offset: number;
  /** Horizontal shift as a multiple of the card step. */
  x: number;
  rotateDeg: number;
  scale: number;
  zIndex: number;
  opacity: number;
}

const ROTATE_PER_STEP_DEG = 7;
const SCALE_LOSS_PER_STEP = 0.1;
const OPACITY_LOSS_PER_STEP = 0.2;
const MIN_OPACITY = 0.35;

/** Shortest signed distance from `active` to `index` on a ring of `count` cards. */
export function ringOffset(index: number, active: number, count: number): number {
  if (count <= 0) return 0;
  const half = Math.floor(count / 2);
  const shifted = (((index - active + half) % count) + count) % count;
  return shifted - half;
}

/** Pose of one card in the fanned stack. The active card (offset 0) is flat and in front. */
export function fanPose(index: number, active: number, count: number): FanPose {
  const offset = ringOffset(index, active, count);
  const distance = Math.abs(offset);
  return {
    offset,
    x: offset,
    rotateDeg: offset * ROTATE_PER_STEP_DEG,
    scale: 1 - distance * SCALE_LOSS_PER_STEP,
    zIndex: count - distance,
    opacity: Math.max(MIN_OPACITY, 1 - distance * OPACITY_LOSS_PER_STEP)
  };
}

export function wrapIndex(index: number, count: number): number {
  return ((index % count) + count) % count;
}
