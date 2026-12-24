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

/** Connection dot. */
export const DOT_FADE_MS = 300;
export const DOT_PULSE_MS = 1200;
export const DOT_PULSE_SCALE_TO = 1.6;
export const DOT_PULSE_OPACITY_TO = 0.35;

export type DotMode = 'pulse' | 'solid' | 'lost';
export type DotStatus = 'connected' | 'connecting' | 'disconnected' | 'error';

/** Connecting pulses, connected is solid, anything that lost the PC fades to the danger colour. */
export const dotModeFor = (status: DotStatus): DotMode =>
  status === 'connecting' ? 'pulse' : status === 'connected' ? 'solid' : 'lost';

/** LIVE and REC marks blink slowly; one blink is a fade out and back in. */
export const BLINK_MS = 1600;
export const BLINK_OPACITY_MIN = 0.35;

/** The active pill of a tab bar or switch slides to the new option; its label colour fades. */
export const TAB_SWITCH_MS = 220;

/** Tiles and rows that come in one after the other on first load. */
export const ITEM_STAGGER_MS = 30;
export const ITEM_STAGGER_CAP = 12;
export const ITEM_IN_MS = 220;
export const ITEM_LIFT_PX = 10;

/**
 * Delay of tile `index` when a grid first shows. 30 ms each, and the 12th tile and every one
 * after it share the same delay, so a long list is on screen in about 360 ms. 0 under reduced
 * motion.
 */
export const itemStaggerDelay = (index: number, reduceMotion: boolean): number => {
  if (reduceMotion || !Number.isFinite(index) || index < 0) return 0;
  return Math.min(Math.floor(index), ITEM_STAGGER_CAP - 1) * ITEM_STAGGER_MS;
};

/** A tile re-flows to a new slot (add, remove, move, rotation, split screen). */
export const REFLOW_MS = 220;

/** Controls and OBS. */
export const CONTROL_MS = 160;
export const THUMB_SCALE_DRAG = 1.25;
export const NOTICE_IN_MS = 200;
export const NOTICE_LIFT_PX = 14;

/** Lists, empty and error states, banners. */
export const LIST_IN_MS = 200;
export const LIST_LIFT_PX = 12;

/** Stack screen changes: a slide between Connection and Launcher, a fade through in pairing. */
export const SCREEN_SLIDE_MS = 280;
export const SCREEN_FADE_MS = 280;

/** Centred dialogs on tablets scale in from here. */
export const DIALOG_SCALE_FROM = 0.92;

/** Where a value between 0 and 1 sits for a toggle that is on or off. */
export const toggleTarget = (on: boolean): 0 | 1 => (on ? 1 : 0);

/** The thumb of a slider grows while a finger holds it. */
export const thumbScaleFor = (dragging: boolean): number => (dragging ? THUMB_SCALE_DRAG : 1);

/** Tablets show a sheet as a centred dialog that scales in; phones slide it up from the bottom. */
export const modalPresentation = (
  variant: 'sheet' | 'center',
  tablet: boolean
): 'sheet' | 'center' => (tablet ? 'center' : variant);

/** 1 while a player is playing (the pause glyph shows), 0 while it is paused (the play glyph). */
export const playPauseProgress = (showsPause: boolean): 0 | 1 => toggleTarget(showsPause);
