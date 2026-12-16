/** Share of a one-screen step's scroll range that the phone rests before it starts to turn. */
export const HOLD_RATIO = 0.55;
/** Scroll length, in step units, that each screen of a step rests for. */
export const SCREEN_HOLD = HOLD_RATIO;
/** Scroll length, in step units, of the turn into the next step. */
export const FLIP_LENGTH = 1 - HOLD_RATIO;
/** Scroll distance per step, as a fraction of the viewport height. */
export const STEP_SCROLL_VH = 0.55;
const FULL_TURN_DEG = 360;
/** Where inside a step a dash click lands, so the phone is at rest. */
const REST_OFFSET = 0.2;

export interface Pose {
  yaw: number;
  pitch: number;
  roll: number;
}

export interface StepFrame {
  /** The step whose screen and text should be showing. */
  index: number;
  /** Which of the step's screens is on top. The next screen covers the one before. */
  sub: number;
  pose: Pose;
  /** 0 while resting, up to 1 as the flip completes. */
  flip: number;
}

const ORIGIN: Pose = { yaw: 0, pitch: 0, roll: 0 };

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function lerp(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

/** Smooth start and finish. */
export function easeInOut(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

/**
 * How far through a tall, pinned section the viewer has scrolled: 0 when its top reaches the
 * top of the viewport, 1 when its bottom reaches the bottom of the viewport.
 */
export function pinnedProgress(
  rectTop: number,
  sectionHeight: number,
  viewportHeight: number
): number {
  const travel = sectionHeight - viewportHeight;
  if (travel <= 0) return 1;
  return clamp01(-rectTop / travel);
}

/** Scroll length of each step: its screens each rest in turn, then the phone turns. */
export function stepLengths(screenCounts: readonly number[]): number[] {
  return screenCounts.map((count) => Math.max(1, count) * SCREEN_HOLD + FLIP_LENGTH);
}

/**
 * The phone rests at each step's pose while the step's screens show one after another, each new
 * screen covering the one before. It then turns a full circle into the next step. The screen and
 * text change halfway through the turn, when the back of the phone faces the viewer.
 * `screenCounts` is how many screens each step has; steps with more screens get more scroll.
 */
export function stepFrame(
  progress: number,
  poses: readonly Pose[],
  screenCounts: readonly number[] = poses.map(() => 1)
): StepFrame {
  const count = poses.length;
  const first = poses[0];
  if (!first) return { index: 0, sub: 0, pose: ORIGIN, flip: 0 };
  const lengths = stepLengths(poses.map((_, index) => screenCounts[index] ?? 1));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const position = clamp01(progress) * total;

  let index = 0;
  let start = 0;
  while (index < count - 1 && position >= start + (lengths[index] ?? 0)) {
    start += lengths[index] ?? 0;
    index += 1;
  }
  const from = poses[index] ?? first;
  const to = poses[index + 1];
  const screens = Math.max(1, screenCounts[index] ?? 1);
  const local = position - start;
  const lastScreen = screens - 1;
  const sub = Math.min(lastScreen, Math.floor(local / SCREEN_HOLD));
  const holdLength = screens * SCREEN_HOLD;
  if (!to || local < holdLength) return { index, sub, pose: from, flip: 0 };

  const flip = clamp01((local - holdLength) / FLIP_LENGTH);
  return turnFrame(index, flip >= 0.5 ? 0 : lastScreen, flip, from, to);
}

/** The pose part way through a full turn from one step's pose to the next. */
function turnFrame(index: number, sub: number, flip: number, from: Pose, to: Pose): StepFrame {
  const eased = easeInOut(flip);
  return {
    index: flip >= 0.5 ? index + 1 : index,
    sub,
    flip,
    pose: {
      yaw: lerp(from.yaw, to.yaw + FULL_TURN_DEG, eased),
      pitch: lerp(from.pitch, to.pitch, eased),
      roll: lerp(from.roll, to.roll, eased)
    }
  };
}

/**
 * The same turn driven by a sideways swipe. `position` is the slide index as a fraction
 * (1.5 is halfway from slide 1 to slide 2). The phone rests exactly on each slide and spends
 * the whole gap between two slides turning, so it follows the finger.
 */
export function swipeFrame(position: number, poses: readonly Pose[]): StepFrame {
  const first = poses[0];
  if (!first) return { index: 0, sub: 0, pose: ORIGIN, flip: 0 };
  const last = poses.length - 1;
  const clamped = Math.min(last, Math.max(0, position));
  const index = Math.min(Math.floor(clamped), last);
  const from = poses[index] ?? first;
  const to = poses[index + 1];
  if (!to) return { index, sub: 0, pose: from, flip: 0 };
  return turnFrame(index, 0, clamped - index, from, to);
}

/** Scroll progress at which step `index` is resting on its first screen, for the progress dashes. */
export function restProgress(
  index: number,
  count: number,
  screenCounts: readonly number[] = []
): number {
  if (count <= 0) return 0;
  const lengths = stepLengths(Array.from({ length: count }, (_, step) => screenCounts[step] ?? 1));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const before = lengths.slice(0, index).reduce((sum, length) => sum + length, 0);
  return clamp01((before + REST_OFFSET) / total);
}

/** How many screens come before step `index`, so a step's screen has one place in a flat stack. */
export function screensBefore(index: number, screenCounts: readonly number[]): number {
  return screenCounts.slice(0, index).reduce((sum, count) => sum + Math.max(1, count), 0);
}

/** Time for the phone to cover about two thirds of the way to where the scroll bar is. */
const SMOOTHING_TIME_CONSTANT_MS = 150;
/** Below this gap the smoothed value snaps to the target and animation stops. */
export const SETTLE_EPSILON = 0.0004;

/**
 * Moves `current` toward `target` by an amount that depends on elapsed time, not on the
 * number of frames, so wheel notches glide the same on 60 Hz and 120 Hz screens.
 */
export function smoothProgress(current: number, target: number, elapsedMs: number): number {
  const step = 1 - Math.exp(-Math.max(0, elapsedMs) / SMOOTHING_TIME_CONSTANT_MS);
  const next = current + (target - current) * step;
  return Math.abs(target - next) < SETTLE_EPSILON ? target : next;
}
