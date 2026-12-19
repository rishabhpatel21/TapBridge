export type Rect = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };
export type Point = { x: number; y: number };

const EDGE_MARGIN_PX = 8;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), Math.max(min, max));

// Minimum time between the popover closing on blur and a tray click that may reopen it. Clicking
// the tray icon blurs the popover first, so without this the same click would close and reopen it.
export const REOPEN_GUARD_MS = 300;

/** True when a tray click is just the click that blurred (and closed) the popover. */
export const isClickThatClosedPopover = (closedAtMs: number | null, nowMs: number): boolean =>
  closedAtMs !== null && nowMs - closedAtMs < REOPEN_GUARD_MS;

// Place the popover on the screen edge nearest the tray icon, kept fully inside the work area.
// Only the icon's horizontal position and which half of the screen it is in are used, never its
// exact y. With an auto-hiding taskbar the work area is the whole screen and the reported icon
// position can be stale, so using it directly left the panel floating mid-screen. Many Linux
// desktops report empty tray bounds; then use the bottom-right corner of the work area.
export const computePopoverPosition = (trayBounds: Rect, popover: Size, workArea: Rect): Point => {
  const hasBounds = trayBounds.width > 0 && trayBounds.height > 0;
  const rightEdge = workArea.x + workArea.width - popover.width - EDGE_MARGIN_PX;
  const bottomEdge = workArea.y + workArea.height - popover.height - EDGE_MARGIN_PX;
  if (!hasBounds) {
    return { x: rightEdge, y: bottomEdge };
  }
  const centredX = Math.round(trayBounds.x + trayBounds.width / 2 - popover.width / 2);
  const trayInUpperHalf = trayBounds.y + trayBounds.height / 2 < workArea.y + workArea.height / 2;
  return {
    x: clamp(centredX, workArea.x + EDGE_MARGIN_PX, rightEdge),
    y: trayInUpperHalf ? workArea.y + EDGE_MARGIN_PX : bottomEdge
  };
};
