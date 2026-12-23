"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.screenLayout = exports.dialogLandscape = exports.columnMaxWidth = exports.contentMaxWidth = exports.gridColumns = exports.railWidth = exports.isLandscape = exports.isTablet = exports.sizeClassOf = exports.PHONE_MARGIN = exports.TABLET_LANDSCAPE_CONTENT_MAX_WIDTH = exports.TABLET_CONTENT_MAX_WIDTH = exports.TABLET_MIN_TILE_WIDTH = exports.TABLET_NAV_RAIL_WIDTH = exports.TABLET_MARGIN = exports.TABLET_TILE_SCALE = exports.TABLET_LANDSCAPE_COLUMNS = exports.TABLET_PORTRAIT_COLUMNS = exports.TABLET_MIN_SHORT_SIDE = exports.MIN_TILE_WIDTH = exports.LANDSCAPE_CONTENT_MAX_WIDTH = exports.NAV_RAIL_WIDTH = exports.LANDSCAPE_COLUMNS = exports.PORTRAIT_COLUMNS = exports.LANDSCAPE_MIN_ASPECT = void 0;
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
/** Shortest side in dp at or above which a window counts as a tablet (iPads, Android tablets). */
exports.TABLET_MIN_SHORT_SIDE = 600;
exports.TABLET_PORTRAIT_COLUMNS = 6;
exports.TABLET_LANDSCAPE_COLUMNS = 8;
/** Launcher tiles, icons and labels are drawn this much larger than on a phone. */
exports.TABLET_TILE_SCALE = 1.35;
/** Side margin of the launcher content on tablets, in dp. */
exports.TABLET_MARGIN = 44;
/** Side navigation rail on tablets: a little wider than the phone rail for larger buttons. */
exports.TABLET_NAV_RAIL_WIDTH = 112;
/** Narrowest a launcher tile may get on a tablet before the grid drops a column. */
exports.TABLET_MIN_TILE_WIDTH = 100;
/** Widest a single column of content grows in portrait on tablets (Controls, pairing, forms). */
exports.TABLET_CONTENT_MAX_WIDTH = 720;
/** Widest the content grows in landscape on tablets; two columns fit inside. */
exports.TABLET_LANDSCAPE_CONTENT_MAX_WIDTH = 1040;
/** Phone side margin of the launcher content, in dp. */
exports.PHONE_MARGIN = 16;
const isUsable = (value) => Number.isFinite(value) && value > 0;
/** Phone or tablet from the window's shortest side. Zero, negative or NaN sizes count as phone. */
const sizeClassOf = (width, height) => isUsable(width) && isUsable(height) && Math.min(width, height) >= exports.TABLET_MIN_SHORT_SIDE
    ? 'tablet'
    : 'phone';
exports.sizeClassOf = sizeClassOf;
const isTablet = (width, height) => (0, exports.sizeClassOf)(width, height) === 'tablet';
exports.isTablet = isTablet;
const isLandscape = (width, height) => isUsable(width) && isUsable(height) && width / height >= exports.LANDSCAPE_MIN_ASPECT;
exports.isLandscape = isLandscape;
/** Width of the navigation rail for the window. */
const railWidth = (width, height) => (0, exports.isTablet)(width, height) ? exports.TABLET_NAV_RAIL_WIDTH : exports.NAV_RAIL_WIDTH;
exports.railWidth = railWidth;
/**
 * Launcher grid columns for the space left after padding and the rail. Phones keep four columns
 * in portrait and use up to eight in landscape; tablets use six and eight. Narrow landscape
 * windows get fewer columns so tiles never get too small.
 */
const gridColumns = (width, height) => {
    const landscape = (0, exports.isLandscape)(width, height);
    if ((0, exports.isTablet)(width, height)) {
        if (!landscape)
            return exports.TABLET_PORTRAIT_COLUMNS;
        const usable = width - exports.TABLET_NAV_RAIL_WIDTH - 2 * exports.TABLET_MARGIN;
        const fit = Math.floor(usable / exports.TABLET_MIN_TILE_WIDTH);
        return Math.max(exports.TABLET_PORTRAIT_COLUMNS, Math.min(exports.TABLET_LANDSCAPE_COLUMNS, fit));
    }
    if (!landscape)
        return exports.PORTRAIT_COLUMNS;
    const usable = width - exports.NAV_RAIL_WIDTH - 2 * exports.PHONE_MARGIN;
    const fit = Math.floor(usable / exports.MIN_TILE_WIDTH);
    return Math.max(exports.PORTRAIT_COLUMNS, Math.min(exports.LANDSCAPE_COLUMNS, fit));
};
exports.gridColumns = gridColumns;
/** Widest a single column of content grows for the window; Infinity where it fills the screen. */
const contentMaxWidth = (width, height) => {
    const landscape = (0, exports.isLandscape)(width, height);
    if ((0, exports.isTablet)(width, height)) {
        return landscape ? exports.TABLET_LANDSCAPE_CONTENT_MAX_WIDTH : exports.TABLET_CONTENT_MAX_WIDTH;
    }
    return landscape ? exports.LANDSCAPE_CONTENT_MAX_WIDTH : Infinity;
};
exports.contentMaxWidth = contentMaxWidth;
/**
 * Widest a screen made of one column (welcome, pairing, forms, state views) grows. The same in
 * both orientations on tablets, so a wide landscape screen does not stretch a single column.
 */
const columnMaxWidth = (width, height) => {
    if ((0, exports.isTablet)(width, height))
        return exports.TABLET_CONTENT_MAX_WIDTH;
    return (0, exports.isLandscape)(width, height) ? exports.LANDSCAPE_CONTENT_MAX_WIDTH : Infinity;
};
exports.columnMaxWidth = columnMaxWidth;
/**
 * Whether a sheet or dialog uses its wide (landscape) layout. Phones keep the plain width test;
 * tablets use the shared aspect rule, so a near-square tablet window gets the portrait layout in
 * every dialog and in the pop-ups placed over it.
 */
const dialogLandscape = (width, height) => (0, exports.isTablet)(width, height) ? (0, exports.isLandscape)(width, height) : width > height;
exports.dialogLandscape = dialogLandscape;
const screenLayout = (width, height) => {
    const tablet = (0, exports.isTablet)(width, height);
    return {
        landscape: (0, exports.isLandscape)(width, height),
        columns: (0, exports.gridColumns)(width, height),
        sizeClass: tablet ? 'tablet' : 'phone',
        tablet,
        tileScale: tablet ? exports.TABLET_TILE_SCALE : 1,
        railWidth: (0, exports.railWidth)(width, height),
        margin: tablet ? exports.TABLET_MARGIN : exports.PHONE_MARGIN,
        contentMaxWidth: (0, exports.contentMaxWidth)(width, height),
        columnMaxWidth: (0, exports.columnMaxWidth)(width, height)
    };
};
exports.screenLayout = screenLayout;
