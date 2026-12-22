"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const gridLayout_1 = require("../src/services/gridLayout");
const m = (0, gridLayout_1.gridMetrics)(370); // four columns, 10px gaps
(0, node_test_1.default)('grid metrics split the width into four equal columns', () => {
    strict_1.default.equal(m.columns, 4);
    strict_1.default.equal(m.cellWidth, 85);
    strict_1.default.equal(m.cellWidth * 4 + gridLayout_1.GRID_GAP_PX * 3 <= 370, true);
    strict_1.default.ok(m.cellHeight > m.cellWidth);
});
(0, node_test_1.default)('metrics never go negative for a tiny or zero width', () => {
    strict_1.default.equal((0, gridLayout_1.gridMetrics)(0).cellWidth, 0);
    strict_1.default.equal((0, gridLayout_1.gridMetrics)(10).cellWidth, 0);
});
(0, node_test_1.default)('slots fill left to right, then wrap to the next row', () => {
    strict_1.default.deepEqual((0, gridLayout_1.slotPosition)(0, m), { x: 0, y: 0 });
    strict_1.default.deepEqual((0, gridLayout_1.slotPosition)(3, m), { x: 3 * 95, y: 0 });
    strict_1.default.deepEqual((0, gridLayout_1.slotPosition)(4, m), { x: 0, y: m.cellHeight + 10 });
});
(0, node_test_1.default)('grid height covers every row and nothing for an empty list', () => {
    strict_1.default.equal((0, gridLayout_1.gridHeight)(0, m), 0);
    strict_1.default.equal((0, gridLayout_1.gridHeight)(4, m), m.cellHeight);
    strict_1.default.equal((0, gridLayout_1.gridHeight)(5, m), 2 * m.cellHeight + 10);
});
(0, node_test_1.default)('a point maps to the slot it is over and clamps to existing slots', () => {
    strict_1.default.equal((0, gridLayout_1.indexAtPoint)({ x: 5, y: 5 }, m, 10), 0);
    strict_1.default.equal((0, gridLayout_1.indexAtPoint)({ x: 100, y: 5 }, m, 10), 1);
    strict_1.default.equal((0, gridLayout_1.indexAtPoint)({ x: 5, y: m.cellHeight + 20 }, m, 10), 4);
    strict_1.default.equal((0, gridLayout_1.indexAtPoint)({ x: 9999, y: 9999 }, m, 6), 5);
    strict_1.default.equal((0, gridLayout_1.indexAtPoint)({ x: -50, y: -50 }, m, 6), 0);
    strict_1.default.equal((0, gridLayout_1.indexAtPoint)({ x: 10, y: 10 }, m, 0), 0);
});
(0, node_test_1.default)('moveItem reorders without mutating the input', () => {
    const original = ['a', 'b', 'c', 'd'];
    strict_1.default.deepEqual((0, gridLayout_1.moveItem)(original, 0, 2), ['b', 'c', 'a', 'd']);
    strict_1.default.deepEqual((0, gridLayout_1.moveItem)(original, 3, 0), ['d', 'a', 'b', 'c']);
    strict_1.default.deepEqual(original, ['a', 'b', 'c', 'd']);
});
(0, node_test_1.default)('moveItem ignores no-op and out-of-range moves', () => {
    const list = ['a', 'b', 'c'];
    strict_1.default.deepEqual((0, gridLayout_1.moveItem)(list, 1, 1), list);
    strict_1.default.deepEqual((0, gridLayout_1.moveItem)(list, -1, 1), list);
    strict_1.default.deepEqual((0, gridLayout_1.moveItem)(list, 1, 5), list);
});
(0, node_test_1.default)('eight landscape columns keep tiles near the portrait size', () => {
    const wide = (0, gridLayout_1.gridMetrics)(650, 8);
    strict_1.default.equal(wide.columns, 8);
    strict_1.default.equal(wide.cellWidth, 72);
    strict_1.default.deepEqual((0, gridLayout_1.slotPosition)(8, wide), { x: 0, y: wide.cellHeight + gridLayout_1.GRID_GAP_PX });
    strict_1.default.equal((0, gridLayout_1.indexAtPoint)({ x: 7 * 82 + 10, y: 5 }, wide, 20), 7);
});
