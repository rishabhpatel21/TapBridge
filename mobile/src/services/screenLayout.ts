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

export type ScreenLayout = {
  landscape: boolean;
  columns: number;
};

export const isLandscape = (width: number, height: number): boolean =>
  width > 0 && height > 0 && width / height >= LANDSCAPE_MIN_ASPECT;

/**
 * Launcher grid columns for the space left after padding and the rail. Portrait keeps four
 * columns; landscape uses up to eight, fewer when the screen is too narrow for tiles that size.
 */
export const gridColumns = (width: number, height: number): number => {
  if (!isLandscape(width, height)) return PORTRAIT_COLUMNS;
  const usable = width - NAV_RAIL_WIDTH - 2 * 16;
  const fit = Math.floor(usable / MIN_TILE_WIDTH);
  return Math.max(PORTRAIT_COLUMNS, Math.min(LANDSCAPE_COLUMNS, fit));
};

export const screenLayout = (width: number, height: number): ScreenLayout => ({
  landscape: isLandscape(width, height),
  columns: gridColumns(width, height)
});
