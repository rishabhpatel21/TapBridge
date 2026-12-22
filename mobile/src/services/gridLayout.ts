/**
 * Pure maths for the launcher grid: where each slot sits, which slot a finger is over, and how
 * a list reorders while a tile is dragged. Kept free of React Native so it can be unit tested.
 */
export const GRID_COLUMNS = 4;
export const GRID_GAP_PX = 10;
/** Tile height as a multiple of its width; leaves room for a two-line name. */
export const TILE_HEIGHT_RATIO = 1.22;

export type GridMetrics = {
  columns: number;
  gap: number;
  cellWidth: number;
  cellHeight: number;
};

export type Point = { x: number; y: number };

export const gridMetrics = (
  containerWidth: number,
  columns: number = GRID_COLUMNS,
  gap: number = GRID_GAP_PX
): GridMetrics => {
  const usable = Math.max(0, containerWidth - gap * (columns - 1));
  const cellWidth = Math.floor(usable / columns);
  return { columns, gap, cellWidth, cellHeight: Math.round(cellWidth * TILE_HEIGHT_RATIO) };
};

/** Top-left corner of slot `index`. */
export const slotPosition = (index: number, m: GridMetrics): Point => ({
  x: (index % m.columns) * (m.cellWidth + m.gap),
  y: Math.floor(index / m.columns) * (m.cellHeight + m.gap)
});

export const gridHeight = (count: number, m: GridMetrics): number => {
  if (count <= 0) return 0;
  const rows = Math.ceil(count / m.columns);
  return rows * m.cellHeight + (rows - 1) * m.gap;
};

/** Slot under a point (such as a dragged tile's centre), clamped to the existing slots. */
export const indexAtPoint = (point: Point, m: GridMetrics, count: number): number => {
  if (count <= 0) return 0;
  const strideX = m.cellWidth + m.gap;
  const strideY = m.cellHeight + m.gap;
  const column = Math.min(m.columns - 1, Math.max(0, Math.floor(point.x / strideX)));
  const row = Math.max(0, Math.floor(point.y / strideY));
  return Math.min(count - 1, row * m.columns + column);
};

/** Copy of `list` with the item at `from` moved to `to`. Out-of-range moves return the list. */
export const moveItem = <T>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  if (from === to || from < 0 || from >= next.length || to < 0 || to >= next.length) return next;
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};
