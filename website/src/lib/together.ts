/** Fraction of the scene's scroll range spent bringing the devices together. */
const CONVERGE_END = 0.5;
const TAP_AT = 0.58;
const LINK_AT = 0.7;
const OPEN_AT = 0.82;

export interface SceneState {
  /** 0 = devices far apart, 1 = together. */
  converge: number;
  /** The phone taps the Spotify tile. */
  tap: boolean;
  /** Signal lines run from the phone to the other screens. */
  link: boolean;
  /** The app has opened on the PC and the other screens confirm it. */
  open: boolean;
}

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * How far through a tall, pinned section the viewer has scrolled: 0 when its top reaches the
 * top of the viewport, 1 when its bottom reaches the bottom of the viewport.
 */
export function pinnedProgress(rectTop: number, sectionHeight: number, viewportHeight: number) {
  const travel = sectionHeight - viewportHeight;
  if (travel <= 0) return 1;
  return clamp01(-rectTop / travel);
}

/** Smooth start and finish for the devices coming together. */
export function easeInOut(value: number): number {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
}

/** Maps scroll progress to what the scene shows. */
export function sceneState(progress: number): SceneState {
  const p = clamp01(progress);
  return {
    converge: easeInOut(p / CONVERGE_END),
    tap: p >= TAP_AT,
    link: p >= LINK_AT,
    open: p >= OPEN_AT
  };
}

/** The finished scene, used with no JavaScript and for reduced motion. */
export const FINAL_SCENE: SceneState = { converge: 1, tap: true, link: true, open: true };
