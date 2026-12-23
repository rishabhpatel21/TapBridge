/** Width in px at or above which a screen counts as wide (a phone turned sideways). */
export const LANDSCAPE_MIN_ASPECT = 1.2;
export const PORTRAIT_COLUMNS = 4;
export const LANDSCAPE_COLUMNS = 8;
/** Width in px reserved for the side navigation rail in landscape. */
export const NAV_RAIL_WIDTH = 88;
/** Widest a single content column grows in landscape on scrolling screens. */
export const LANDSCAPE_CONTENT_MAX_WIDTH = 720;
/** Narrowest a launcher tile may get before the grid drops a column. */
export const MIN_TILE_WIDTH = 76;

/** Shortest side in dp at or above which a window counts as a tablet (iPads, Android tablets). */
export const TABLET_MIN_SHORT_SIDE = 600;
export const TABLET_PORTRAIT_COLUMNS = 6;
export const TABLET_LANDSCAPE_COLUMNS = 8;
/** Launcher tiles, icons and labels are drawn this much larger than on a phone. */
export const TABLET_TILE_SCALE = 1.35;
/** Side margin of the launcher content on tablets, in dp. */
export const TABLET_MARGIN = 44;
/** Side navigation rail on tablets: a little wider than the phone rail for larger buttons. */
export const TABLET_NAV_RAIL_WIDTH = 112;
/** Narrowest a launcher tile may get on a tablet before the grid drops a column. */
export const TABLET_MIN_TILE_WIDTH = 100;
/** Widest a single column of content grows in portrait on tablets (Controls, pairing, forms). */
export const TABLET_CONTENT_MAX_WIDTH = 720;
/** Widest the content grows in landscape on tablets; two columns fit inside. */
export const TABLET_LANDSCAPE_CONTENT_MAX_WIDTH = 1040;
/** Phone side margin of the launcher content, in dp. */
export const PHONE_MARGIN = 16;

export type SizeClass = 'phone' | 'tablet';

export type ScreenLayout = {
  landscape: boolean;
  columns: number;
  sizeClass: SizeClass;
  tablet: boolean;
  /** 1 on phones, TABLET_TILE_SCALE on tablets. */
  tileScale: number;
  /** Width in dp the side rail takes in landscape. */
  railWidth: number;
  /** Side margin of the launcher content. */
  margin: number;
  /** Widest the content grows (room for two columns in landscape); Infinity on phones in portrait. */
  contentMaxWidth: number;
  /** Widest a screen made of a single column grows. */
  columnMaxWidth: number;
};

const isUsable = (value: number): boolean => Number.isFinite(value) && value > 0;

/** Phone or tablet from the window's shortest side. Zero, negative or NaN sizes count as phone. */
export const sizeClassOf = (width: number, height: number): SizeClass =>
  isUsable(width) && isUsable(height) && Math.min(width, height) >= TABLET_MIN_SHORT_SIDE
    ? 'tablet'
    : 'phone';

export const isTablet = (width: number, height: number): boolean =>
  sizeClassOf(width, height) === 'tablet';

export const isLandscape = (width: number, height: number): boolean =>
  isUsable(width) && isUsable(height) && width / height >= LANDSCAPE_MIN_ASPECT;

/** Width of the navigation rail for the window. */
export const railWidth = (width: number, height: number): number =>
  isTablet(width, height) ? TABLET_NAV_RAIL_WIDTH : NAV_RAIL_WIDTH;

/**
 * Launcher grid columns for the space left after padding and the rail. Phones keep four columns
 * in portrait and use up to eight in landscape; tablets use six and eight. Narrow landscape
 * windows get fewer columns so tiles never get too small.
 */
export const gridColumns = (width: number, height: number): number => {
  const landscape = isLandscape(width, height);
  if (isTablet(width, height)) {
    if (!landscape) return TABLET_PORTRAIT_COLUMNS;
    const usable = width - TABLET_NAV_RAIL_WIDTH - 2 * TABLET_MARGIN;
    const fit = Math.floor(usable / TABLET_MIN_TILE_WIDTH);
    return Math.max(TABLET_PORTRAIT_COLUMNS, Math.min(TABLET_LANDSCAPE_COLUMNS, fit));
  }
  if (!landscape) return PORTRAIT_COLUMNS;
  const usable = width - NAV_RAIL_WIDTH - 2 * PHONE_MARGIN;
  const fit = Math.floor(usable / MIN_TILE_WIDTH);
  return Math.max(PORTRAIT_COLUMNS, Math.min(LANDSCAPE_COLUMNS, fit));
};

/** Widest a single column of content grows for the window; Infinity where it fills the screen. */
export const contentMaxWidth = (width: number, height: number): number => {
  const landscape = isLandscape(width, height);
  if (isTablet(width, height)) {
    return landscape ? TABLET_LANDSCAPE_CONTENT_MAX_WIDTH : TABLET_CONTENT_MAX_WIDTH;
  }
  return landscape ? LANDSCAPE_CONTENT_MAX_WIDTH : Infinity;
};

/**
 * Widest a screen made of one column (welcome, pairing, forms, state views) grows. The same in
 * both orientations on tablets, so a wide landscape screen does not stretch a single column.
 */
export const columnMaxWidth = (width: number, height: number): number => {
  if (isTablet(width, height)) return TABLET_CONTENT_MAX_WIDTH;
  return isLandscape(width, height) ? LANDSCAPE_CONTENT_MAX_WIDTH : Infinity;
};

/**
 * Whether a sheet or dialog uses its wide (landscape) layout. Phones keep the plain width test;
 * tablets use the shared aspect rule, so a near-square tablet window gets the portrait layout in
 * every dialog and in the pop-ups placed over it.
 */
export const dialogLandscape = (width: number, height: number): boolean =>
  isTablet(width, height) ? isLandscape(width, height) : width > height;

export const screenLayout = (width: number, height: number): ScreenLayout => {
  const tablet = isTablet(width, height);
  return {
    landscape: isLandscape(width, height),
    columns: gridColumns(width, height),
    sizeClass: tablet ? 'tablet' : 'phone',
    tablet,
    tileScale: tablet ? TABLET_TILE_SCALE : 1,
    railWidth: railWidth(width, height),
    margin: tablet ? TABLET_MARGIN : PHONE_MARGIN,
    contentMaxWidth: contentMaxWidth(width, height),
    columnMaxWidth: columnMaxWidth(width, height)
  };
};
