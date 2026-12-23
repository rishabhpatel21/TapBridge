export type ScrimRect = { top: number; left: number; width: number; height: number };

export const SCAN_FRAME_SIZE_PX = 240;
export const SCAN_FRAME_TOP_RATIO = 0.14;

/**
 * Four rectangles that dim everything around the square scan window, so the
 * window and its corner brackets stay readable on any camera image.
 * Returns an empty list when the screen is too small to hold the window.
 */
export const computeScrimRects = (
  screenWidth: number,
  screenHeight: number,
  frameSize: number = SCAN_FRAME_SIZE_PX,
  topRatio: number = SCAN_FRAME_TOP_RATIO
): ScrimRect[] => {
  const valid = [screenWidth, screenHeight, frameSize].every(Number.isFinite);
  if (!valid || frameSize <= 0 || screenWidth < frameSize || screenHeight < frameSize) return [];
  const frameTop = Math.round(screenHeight * topRatio);
  const frameLeft = Math.round((screenWidth - frameSize) / 2);
  const frameBottom = frameTop + frameSize;
  const frameRight = frameLeft + frameSize;
  return [
    { top: 0, left: 0, width: screenWidth, height: frameTop },
    {
      top: frameBottom,
      left: 0,
      width: screenWidth,
      height: Math.max(0, screenHeight - frameBottom)
    },
    { top: frameTop, left: 0, width: frameLeft, height: frameSize },
    {
      top: frameTop,
      left: frameRight,
      width: Math.max(0, screenWidth - frameRight),
      height: frameSize
    }
  ];
};

export type ScanFrame = { top: number; left: number; size: number };
export type ScanSheetRect =
  | { placement: 'bottom'; left: number; width: number }
  | { placement: 'side'; right: number; width: number };

export const TABLET_SCAN_FRAME_SIZE_PX = 340;
export const TABLET_SCAN_TOP_RATIO = 0.12;
/** Widest the steps card grows in tablet portrait. */
export const TABLET_SCAN_SHEET_MAX_WIDTH_PX = 640;
/** Width of the steps card beside the camera in tablet landscape. */
export const TABLET_SCAN_PANEL_WIDTH_PX = 440;
export const TABLET_SCAN_EDGE_PX = 32;
const MIN_FRAME_PX = 160;

const sane = (value: number): boolean => Number.isFinite(value) && value > 0;

/**
 * Where the square scan window sits. Phones keep the original spot (240px, 14% from the top,
 * centred). Tablets get a larger window: centred under the top bar in portrait, centred in the
 * area left of the steps card in landscape. Bad sizes fall back to the phone window.
 */
export const scanFrame = (
  width: number,
  height: number,
  tablet: boolean,
  landscape: boolean
): ScanFrame => {
  const phone: ScanFrame = {
    size: SCAN_FRAME_SIZE_PX,
    top: Math.round(height * SCAN_FRAME_TOP_RATIO),
    left: Math.round((width - SCAN_FRAME_SIZE_PX) / 2)
  };
  if (!tablet || !sane(width) || !sane(height)) return phone;
  if (!landscape) {
    const size = Math.min(TABLET_SCAN_FRAME_SIZE_PX, Math.max(MIN_FRAME_PX, width - 2 * 48));
    return {
      size,
      top: Math.round(height * TABLET_SCAN_TOP_RATIO),
      left: Math.round((width - size) / 2)
    };
  }
  const cameraWidth = width - TABLET_SCAN_PANEL_WIDTH_PX - 2 * TABLET_SCAN_EDGE_PX;
  const size = Math.min(
    TABLET_SCAN_FRAME_SIZE_PX,
    Math.max(MIN_FRAME_PX, Math.min(cameraWidth - 2 * 48, height - 2 * 96))
  );
  return {
    size,
    top: Math.round((height - size) / 2),
    left: Math.round((cameraWidth - size) / 2) + TABLET_SCAN_EDGE_PX / 2
  };
};

/** Where the steps card goes on tablets; null on phones, where it fills the bottom edge. */
export const scanSheetRect = (
  width: number,
  tablet: boolean,
  landscape: boolean
): ScanSheetRect | null => {
  if (!tablet || !sane(width)) return null;
  if (landscape) {
    return { placement: 'side', right: TABLET_SCAN_EDGE_PX, width: TABLET_SCAN_PANEL_WIDTH_PX };
  }
  const sheetWidth = Math.min(TABLET_SCAN_SHEET_MAX_WIDTH_PX, width);
  return { placement: 'bottom', left: Math.round((width - sheetWidth) / 2), width: sheetWidth };
};

/** Scrim around any scan window; `computeScrimRects` is this for the phone window. */
export const scrimRectsAround = (
  screenWidth: number,
  screenHeight: number,
  frame: ScanFrame
): ScrimRect[] => {
  const valid = [screenWidth, screenHeight, frame.size, frame.top, frame.left].every(
    Number.isFinite
  );
  if (!valid || frame.size <= 0 || screenWidth < frame.size || screenHeight < frame.size) return [];
  const frameBottom = frame.top + frame.size;
  const frameRight = frame.left + frame.size;
  return [
    { top: 0, left: 0, width: screenWidth, height: Math.max(0, frame.top) },
    {
      top: frameBottom,
      left: 0,
      width: screenWidth,
      height: Math.max(0, screenHeight - frameBottom)
    },
    { top: frame.top, left: 0, width: Math.max(0, frame.left), height: frame.size },
    {
      top: frame.top,
      left: frameRight,
      width: Math.max(0, screenWidth - frameRight),
      height: frame.size
    }
  ];
};
