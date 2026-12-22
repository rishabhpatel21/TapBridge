"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.moveItem = exports.indexAtPoint = exports.gridHeight = exports.slotPosition = exports.gridMetrics = exports.TILE_HEIGHT_RATIO = exports.GRID_GAP_PX = exports.GRID_COLUMNS = void 0;
/**
 * Pure maths for the launcher grid: where each slot sits, which slot a finger is over, and how
 * a list reorders while a tile is dragged. Kept free of React Native so it can be unit tested.
 */
exports.GRID_COLUMNS = 4;
exports.GRID_GAP_PX = 10;
/** Tile height as a multiple of its width; leaves room for a two-line name. */
exports.TILE_HEIGHT_RATIO = 1.22;
const gridMetrics = (containerWidth, columns = exports.GRID_COLUMNS, gap = exports.GRID_GAP_PX) => {
    const usable = Math.max(0, containerWidth - gap * (columns - 1));
    const cellWidth = Math.floor(usable / columns);
    return { columns, gap, cellWidth, cellHeight: Math.round(cellWidth * exports.TILE_HEIGHT_RATIO) };
};
exports.gridMetrics = gridMetrics;
/** Top-left corner of slot `index`. */
const slotPosition = (index, m) => ({
    x: (index % m.columns) * (m.cellWidth + m.gap),
    y: Math.floor(index / m.columns) * (m.cellHeight + m.gap)
});
exports.slotPosition = slotPosition;
const gridHeight = (count, m) => {
    if (count <= 0)
        return 0;
    const rows = Math.ceil(count / m.columns);
    return rows * m.cellHeight + (rows - 1) * m.gap;
};
exports.gridHeight = gridHeight;
/** Slot under a point (such as a dragged tile's centre), clamped to the existing slots. */
const indexAtPoint = (point, m, count) => {
    if (count <= 0)
        return 0;
    const strideX = m.cellWidth + m.gap;
    const strideY = m.cellHeight + m.gap;
    const column = Math.min(m.columns - 1, Math.max(0, Math.floor(point.x / strideX)));
    const row = Math.max(0, Math.floor(point.y / strideY));
    return Math.min(count - 1, row * m.columns + column);
};
exports.indexAtPoint = indexAtPoint;
/** Copy of `list` with the item at `from` moved to `to`. Out-of-range moves return the list. */
const moveItem = (list, from, to) => {
    const next = [...list];
    if (from === to || from < 0 || from >= next.length || to < 0 || to >= next.length)
        return next;
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    return next;
};
exports.moveItem = moveItem;
