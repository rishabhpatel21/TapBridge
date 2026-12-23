"use strict";
/**
 * Motion tokens and the reduce-motion rule. Pure on purpose (no React Native imports), so the
 * rule can be unit tested. Durations are in milliseconds, distances in dp, angles in degrees.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.SCREEN_FADE_MS = exports.SCREEN_SLIDE_MS = exports.LIST_LIFT_PX = exports.LIST_IN_MS = exports.NOTICE_LIFT_PX = exports.NOTICE_IN_MS = exports.THUMB_SCALE_DRAG = exports.CONTROL_MS = exports.REFLOW_MS = exports.itemStaggerDelay = exports.ITEM_LIFT_PX = exports.ITEM_IN_MS = exports.ITEM_STAGGER_CAP = exports.ITEM_STAGGER_MS = exports.TAB_SWITCH_MS = exports.BLINK_OPACITY_MIN = exports.BLINK_MS = exports.dotModeFor = exports.DOT_PULSE_OPACITY_TO = exports.DOT_PULSE_SCALE_TO = exports.DOT_PULSE_MS = exports.DOT_FADE_MS = exports.shakeOffsets = exports.staggerDelay = exports.allowsShake = exports.allowsLoops = exports.motionDuration = exports.EASE_IN_OUT = exports.EASE_IN = exports.EASE_OUT = exports.BADGE_VISIBLE_MS = exports.BADGE_IN_MS = exports.TILE_PULSE_SCALE = exports.TILE_PULSE_MS = exports.SHIMMER_OPACITY_MIN = exports.SHIMMER_MS = exports.SHAKE_SWINGS = exports.SHAKE_DISTANCE_PX = exports.SHAKE_STEP_MS = exports.COLLAPSE_MS = exports.PULSE_OPACITY_FROM = exports.PULSE_SCALE_TO = exports.PULSE_MS = exports.STAGGER_MS = exports.LOGO_SCALE_FROM = exports.LOGO_IN_MS = exports.LIFT_PX = exports.FADE_IN_MS = exports.EXIT_MS = exports.ENTER_MS = void 0;
exports.playPauseProgress = exports.modalPresentation = exports.thumbScaleFor = exports.toggleTarget = exports.DIALOG_SCALE_FROM = void 0;
/** Screens, sheets and dialogs coming in. */
exports.ENTER_MS = 260;
exports.EXIT_MS = 200;
/** A screen's content fading and lifting in. */
exports.FADE_IN_MS = 420;
exports.LIFT_PX = 14;
/** Logo fade and scale on the splash and loading screens. */
exports.LOGO_IN_MS = 520;
exports.LOGO_SCALE_FROM = 0.86;
/** Delay between neighbouring items of a staggered group (rings, rows). */
exports.STAGGER_MS = 160;
/** One full pulse of a ring or progress dot. */
exports.PULSE_MS = 1800;
exports.PULSE_SCALE_TO = 1.08;
exports.PULSE_OPACITY_FROM = 0.35;
/** Rings collapsing into the disc when pairing is approved. */
exports.COLLAPSE_MS = 380;
/** Shake for a rejection or a failed launch: a few quick swings that settle. */
exports.SHAKE_STEP_MS = 60;
exports.SHAKE_DISTANCE_PX = 8;
exports.SHAKE_SWINGS = 3;
/** Skeleton shimmer sweep. */
exports.SHIMMER_MS = 1400;
exports.SHIMMER_OPACITY_MIN = 0.45;
/** Tile press pulse and result badge. */
exports.TILE_PULSE_MS = 220;
exports.TILE_PULSE_SCALE = 1.06;
exports.BADGE_IN_MS = 180;
exports.BADGE_VISIBLE_MS = 1600;
/** Control points of the cubic-bezier easing curves. */
exports.EASE_OUT = [0.33, 1, 0.68, 1];
exports.EASE_IN = [0.32, 0, 0.67, 0];
exports.EASE_IN_OUT = [0.45, 0, 0.55, 1];
/** A duration that collapses to 0 when the person asked for reduced motion. */
const motionDuration = (ms, reduceMotion) => reduceMotion || !Number.isFinite(ms) || ms < 0 ? 0 : ms;
exports.motionDuration = motionDuration;
/** Loops (pulses, shimmer, sweeps) never run under reduced motion. */
const allowsLoops = (reduceMotion) => !reduceMotion;
exports.allowsLoops = allowsLoops;
/** Shakes and other jolts never run under reduced motion; the colour change still shows. */
const allowsShake = (reduceMotion) => !reduceMotion;
exports.allowsShake = allowsShake;
/** Delay of item `index` in a staggered group; 0 for all of them under reduced motion. */
const staggerDelay = (index, reduceMotion) => reduceMotion || !Number.isFinite(index) || index < 0 ? 0 : Math.floor(index) * exports.STAGGER_MS;
exports.staggerDelay = staggerDelay;
/**
 * Horizontal offsets of a shake, ending at rest: [+d, -d, +d, -d, +d, -d, 0] style, with the swing
 * shrinking. Empty under reduced motion.
 */
const shakeOffsets = (reduceMotion) => {
    if (!(0, exports.allowsShake)(reduceMotion))
        return [];
    const swings = [];
    for (let swing = 0; swing < exports.SHAKE_SWINGS; swing += 1) {
        const distance = exports.SHAKE_DISTANCE_PX * (1 - swing / (exports.SHAKE_SWINGS + 1));
        swings.push(distance, -distance);
    }
    swings.push(0);
    return swings;
};
exports.shakeOffsets = shakeOffsets;
/** Connection dot. */
exports.DOT_FADE_MS = 300;
exports.DOT_PULSE_MS = 1200;
exports.DOT_PULSE_SCALE_TO = 1.6;
exports.DOT_PULSE_OPACITY_TO = 0.35;
/** Connecting pulses, connected is solid, anything that lost the PC fades to the danger colour. */
const dotModeFor = (status) => status === 'connecting' ? 'pulse' : status === 'connected' ? 'solid' : 'lost';
exports.dotModeFor = dotModeFor;
/** LIVE and REC marks blink slowly; one blink is a fade out and back in. */
exports.BLINK_MS = 1600;
exports.BLINK_OPACITY_MIN = 0.35;
/** The active pill of a tab bar or switch slides to the new option; its label colour fades. */
exports.TAB_SWITCH_MS = 220;
/** Tiles and rows that come in one after the other on first load. */
exports.ITEM_STAGGER_MS = 30;
exports.ITEM_STAGGER_CAP = 12;
exports.ITEM_IN_MS = 220;
exports.ITEM_LIFT_PX = 10;
/**
 * Delay of tile `index` when a grid first shows. 30 ms each, and the 12th tile and every one
 * after it share the same delay, so a long list is on screen in about 360 ms. 0 under reduced
 * motion.
 */
const itemStaggerDelay = (index, reduceMotion) => {
    if (reduceMotion || !Number.isFinite(index) || index < 0)
        return 0;
    return Math.min(Math.floor(index), exports.ITEM_STAGGER_CAP - 1) * exports.ITEM_STAGGER_MS;
};
exports.itemStaggerDelay = itemStaggerDelay;
/** A tile re-flows to a new slot (add, remove, move, rotation, split screen). */
exports.REFLOW_MS = 220;
/** Controls and OBS. */
exports.CONTROL_MS = 160;
exports.THUMB_SCALE_DRAG = 1.25;
exports.NOTICE_IN_MS = 200;
exports.NOTICE_LIFT_PX = 14;
/** Lists, empty and error states, banners. */
exports.LIST_IN_MS = 200;
exports.LIST_LIFT_PX = 12;
/** Stack screen changes: a slide between Connection and Launcher, a fade through in pairing. */
exports.SCREEN_SLIDE_MS = 280;
exports.SCREEN_FADE_MS = 280;
/** Centred dialogs on tablets scale in from here. */
exports.DIALOG_SCALE_FROM = 0.92;
/** Where a value between 0 and 1 sits for a toggle that is on or off. */
const toggleTarget = (on) => (on ? 1 : 0);
exports.toggleTarget = toggleTarget;
/** The thumb of a slider grows while a finger holds it. */
const thumbScaleFor = (dragging) => (dragging ? exports.THUMB_SCALE_DRAG : 1);
exports.thumbScaleFor = thumbScaleFor;
/** Tablets show a sheet as a centred dialog that scales in; phones slide it up from the bottom. */
const modalPresentation = (variant, tablet) => (tablet ? 'center' : variant);
exports.modalPresentation = modalPresentation;
/** 1 while a player is playing (the pause glyph shows), 0 while it is paused (the play glyph). */
const playPauseProgress = (showsPause) => (0, exports.toggleTarget)(showsPause);
exports.playPauseProgress = playPauseProgress;
