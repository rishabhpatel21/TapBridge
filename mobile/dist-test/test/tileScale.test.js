"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const tileScale_1 = require("../src/services/tileScale");
const screenLayout_1 = require("../src/services/screenLayout");
(0, node_test_1.default)('a scale of 1 leaves phone sizes exactly as they are', () => {
    strict_1.default.equal((0, tileScale_1.scaled)(40, 1), 40);
    strict_1.default.equal((0, tileScale_1.scaled)(11, 1), 11);
});
(0, node_test_1.default)('the tablet scale enlarges sizes by about a third and rounds to whole dp', () => {
    strict_1.default.equal((0, tileScale_1.scaled)(40, screenLayout_1.TABLET_TILE_SCALE), 54);
    strict_1.default.equal((0, tileScale_1.scaled)(24, screenLayout_1.TABLET_TILE_SCALE), 32);
    strict_1.default.equal((0, tileScale_1.scaled)(11, screenLayout_1.TABLET_TILE_SCALE), 15);
});
(0, node_test_1.default)('an invalid scale keeps the original size', () => {
    strict_1.default.equal((0, tileScale_1.scaled)(40, 0), 40);
    strict_1.default.equal((0, tileScale_1.scaled)(40, -2), 40);
    strict_1.default.equal((0, tileScale_1.scaled)(40, Number.NaN), 40);
    strict_1.default.equal((0, tileScale_1.scaled)(40, Infinity), 40);
});
