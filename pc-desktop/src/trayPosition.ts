export type Rect = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };
export type Point = { x: number; y: number };

const EDGE_MARGIN_PX = 8;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

// Place the popover next to the tray icon, kept fully inside the work area.
// Many Linux desktops report empty tray bounds; then use the bottom-right
// corner of the work area.
export const computePopoverPosition = (trayBounds: Rect, popover: Size, workArea: Rect): Point => {
  const hasBounds = trayBounds.width > 0 && trayBounds.height > 0;
  const rightEdge = workArea.x + workArea.width - popover.width - EDGE_MARGIN_PX;
  const bottomEdge = workArea.y + workArea.height - popover.height - EDGE_MARGIN_PX;
  if (!hasBounds) {
    return { x: rightEdge, y: bottomEdge };
  }
  const centredX = Math.round(trayBounds.x + trayBounds.width / 2 - popover.width / 2);
  const trayInUpperHalf = trayBounds.y + trayBounds.height / 2 < workArea.y + workArea.height / 2;
  const y = trayInUpperHalf
    ? trayBounds.y + trayBounds.height + EDGE_MARGIN_PX
    : trayBounds.y - popover.height - EDGE_MARGIN_PX;
  return {
    x: clamp(centredX, workArea.x + EDGE_MARGIN_PX, rightEdge),
    y: clamp(y, workArea.y + EDGE_MARGIN_PX, bottomEdge)
  };
};
