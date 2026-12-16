"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.screenLayout = exports.gridColumns = exports.isLandscape = exports.MIN_TILE_WIDTH = exports.LANDSCAPE_CONTENT_MAX_WIDTH = exports.NAV_RAIL_WIDTH = exports.LANDSCAPE_COLUMNS = exports.PORTRAIT_COLUMNS = exports.LANDSCAPE_MIN_ASPECT = void 0;
/** Width in px at or above which a screen counts as wide (a phone turned sideways). */
exports.LANDSCAPE_MIN_ASPECT = 1.2;
exports.PORTRAIT_COLUMNS = 4;
exports.LANDSCAPE_COLUMNS = 8;
/** Width in px reserved for the side navigation rail in landscape. */
exports.NAV_RAIL_WIDTH = 88;
/** Widest a single content column grows in landscape on scrolling screens. */
exports.LANDSCAPE_CONTENT_MAX_WIDTH = 720;
/** Narrowest a launcher tile may get before the grid drops a column. */
exports.MIN_TILE_WIDTH = 76;
const isLandscape = (width, height) => width > 0 && height > 0 && width / height >= exports.LANDSCAPE_MIN_ASPECT;
exports.isLandscape = isLandscape;
/**
 * Launcher grid columns for the space left after padding and the rail. Portrait keeps four
 * columns; landscape uses up to eight, fewer when the screen is too narrow for tiles that size.
 */
const gridColumns = (width, height) => {
    if (!(0, exports.isLandscape)(width, height))
        return exports.PORTRAIT_COLUMNS;
    const usable = width - exports.NAV_RAIL_WIDTH - 2 * 16;
    const fit = Math.floor(usable / exports.MIN_TILE_WIDTH);
    return Math.max(exports.PORTRAIT_COLUMNS, Math.min(exports.LANDSCAPE_COLUMNS, fit));
};
exports.gridColumns = gridColumns;
const screenLayout = (width, height) => ({
    landscape: (0, exports.isLandscape)(width, height),
    columns: (0, exports.gridColumns)(width, height)
});
exports.screenLayout = screenLayout;
