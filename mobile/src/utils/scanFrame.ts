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
