"use strict";
/**
 * Pure rules for the small Lottie animations. Kept free of React Native so they can be tested.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.LOTTIE_FINAL_PROGRESS = exports.lottieModeFor = exports.momentColorFilters = exports.LOTTIE_LAYER_INK = exports.LOTTIE_LAYER_DANGER = exports.LOTTIE_LAYER_ACCENT = exports.LOTTIE_MAX_BYTES = void 0;
/** Each hand-made animation file stays below this size, in bytes. */
exports.LOTTIE_MAX_BYTES = 20 * 1024;
/** Names of the Lottie layers that take a theme colour. */
exports.LOTTIE_LAYER_ACCENT = 'accent';
exports.LOTTIE_LAYER_DANGER = 'danger';
exports.LOTTIE_LAYER_INK = 'ink';
/** Colour filters that paint the named layers with theme colours; layers without a tint keep theirs. */
const momentColorFilters = (tints) => {
    const filters = [];
    if (tints.accent)
        filters.push({ keypath: exports.LOTTIE_LAYER_ACCENT, color: tints.accent });
    if (tints.danger)
        filters.push({ keypath: exports.LOTTIE_LAYER_DANGER, color: tints.danger });
    if (tints.ink)
        filters.push({ keypath: exports.LOTTIE_LAYER_INK, color: tints.ink });
    return filters;
};
exports.momentColorFilters = momentColorFilters;
const lottieModeFor = (reduceMotion, nativeAvailable) => {
    if (!nativeAvailable)
        return 'fallback';
    return reduceMotion ? 'static' : 'animated';
};
exports.lottieModeFor = lottieModeFor;
/** The progress of the finished frame, used for the static picture. */
exports.LOTTIE_FINAL_PROGRESS = 1;
