/**
 * Motion tokens and the reduce-motion rule. Pure on purpose (no React Native imports), so the
 * rule can be unit tested. Durations are in milliseconds, distances in dp, angles in degrees.
 */

/** Screens, sheets and dialogs coming in. */
export const ENTER_MS = 260;
export const EXIT_MS = 200;
/** A screen's content fading and lifting in. */
export const FADE_IN_MS = 420;
export const LIFT_PX = 14;
/** Logo fade and scale on the splash and loading screens. */
export const LOGO_IN_MS = 520;
export const LOGO_SCALE_FROM = 0.86;
/** Delay between neighbouring items of a staggered group (rings, rows). */
export const STAGGER_MS = 160;
/** One full pulse of a ring or progress dot. */
export const PULSE_MS = 1800;
export const PULSE_SCALE_TO = 1.08;
export const PULSE_OPACITY_FROM = 0.35;
/** Rings collapsing into the disc when pairing is approved. */
export const COLLAPSE_MS = 380;
/** Shake for a rejection or a failed launch: a few quick swings that settle. */
export const SHAKE_STEP_MS = 60;
export const SHAKE_DISTANCE_PX = 8;
export const SHAKE_SWINGS = 3;
/** Skeleton shimmer sweep. */
export const SHIMMER_MS = 1400;
export const SHIMMER_OPACITY_MIN = 0.45;
/** Tile press pulse and result badge. */
export const TILE_PULSE_MS = 220;
export const TILE_PULSE_SCALE = 1.06;
export const BADGE_IN_MS = 180;
export const BADGE_VISIBLE_MS = 1600;
/** Control points of the cubic-bezier easing curves. */
export const EASE_OUT: readonly [number, number, number, number] = [0.33, 1, 0.68, 1];
export const EASE_IN: readonly [number, number, number, number] = [0.32, 0, 0.67, 0];
export const EASE_IN_OUT: readonly [number, number, number, number] = [0.45, 0, 0.55, 1];

/** A duration that collapses to 0 when the person asked for reduced motion. */
export const motionDuration = (ms: number, reduceMotion: boolean): number =>
  reduceMotion || !Number.isFinite(ms) || ms < 0 ? 0 : ms;

/** Loops (pulses, shimmer, sweeps) never run under reduced motion. */
export const allowsLoops = (reduceMotion: boolean): boolean => !reduceMotion;

/** Shakes and other jolts never run under reduced motion; the colour change still shows. */
export const allowsShake = (reduceMotion: boolean): boolean => !reduceMotion;

/** Delay of item `index` in a staggered group; 0 for all of them under reduced motion. */
export const staggerDelay = (index: number, reduceMotion: boolean): number =>
  reduceMotion || !Number.isFinite(index) || index < 0 ? 0 : Math.floor(index) * STAGGER_MS;

/**
 * Horizontal offsets of a shake, ending at rest: [+d, -d, +d, -d, +d, -d, 0] style, with the swing
 * shrinking. Empty under reduced motion.
 */
export const shakeOffsets = (reduceMotion: boolean): number[] => {
  if (!allowsShake(reduceMotion)) return [];
  const swings: number[] = [];
  for (let swing = 0; swing < SHAKE_SWINGS; swing += 1) {
    const distance = SHAKE_DISTANCE_PX * (1 - swing / (SHAKE_SWINGS + 1));
    swings.push(distance, -distance);
  }
  swings.push(0);
  return swings;
};
