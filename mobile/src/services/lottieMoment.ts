/**
 * Pure rules for the small Lottie animations. Kept free of React Native so they can be tested.
 */

/** Each hand-made animation file stays below this size, in bytes. */
export const LOTTIE_MAX_BYTES = 20 * 1024;

/** Names of the Lottie layers that take a theme colour. */
export const LOTTIE_LAYER_ACCENT = 'accent';
export const LOTTIE_LAYER_DANGER = 'danger';
export const LOTTIE_LAYER_INK = 'ink';

export type LottieTints = { accent?: string; danger?: string; ink?: string };
export type LottieColorFilter = { keypath: string; color: string };

/** Colour filters that paint the named layers with theme colours; layers without a tint keep theirs. */
export const momentColorFilters = (tints: LottieTints): LottieColorFilter[] => {
  const filters: LottieColorFilter[] = [];
  if (tints.accent) filters.push({ keypath: LOTTIE_LAYER_ACCENT, color: tints.accent });
  if (tints.danger) filters.push({ keypath: LOTTIE_LAYER_DANGER, color: tints.danger });
  if (tints.ink) filters.push({ keypath: LOTTIE_LAYER_INK, color: tints.ink });
  return filters;
};

/**
 * `animated` plays once, `static` shows the finished frame (reduced motion), `fallback` shows the
 * plain icon because the native Lottie module is not in this build.
 */
export type LottieMode = 'animated' | 'static' | 'fallback';

export const lottieModeFor = (reduceMotion: boolean, nativeAvailable: boolean): LottieMode => {
  if (!nativeAvailable) return 'fallback';
  return reduceMotion ? 'static' : 'animated';
};

/** The progress of the finished frame, used for the static picture. */
export const LOTTIE_FINAL_PROGRESS = 1;
