"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const screenLayout_1 = require("../src/services/screenLayout");
(0, node_test_1.default)('phones held upright are portrait and keep four columns', () => {
    strict_1.default.equal((0, screenLayout_1.isLandscape)(390, 844), false);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(390, 844), screenLayout_1.PORTRAIT_COLUMNS);
});
(0, node_test_1.default)('phones on their side are landscape with a wider grid', () => {
    strict_1.default.equal((0, screenLayout_1.isLandscape)(844, 390), true);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(844, 390), screenLayout_1.LANDSCAPE_COLUMNS);
});
(0, node_test_1.default)('small landscape screens drop columns but never below four', () => {
    strict_1.default.equal((0, screenLayout_1.gridColumns)(568, 320), 5);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(480, 320), screenLayout_1.PORTRAIT_COLUMNS);
});
(0, node_test_1.default)('near-square screens such as split windows count as portrait', () => {
    strict_1.default.equal((0, screenLayout_1.isLandscape)(600, 560), false);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(600, 560), screenLayout_1.PORTRAIT_COLUMNS);
});
(0, node_test_1.default)('zero or invalid sizes fall back to portrait', () => {
    strict_1.default.equal((0, screenLayout_1.isLandscape)(0, 0), false);
    strict_1.default.deepEqual((0, screenLayout_1.screenLayout)(0, 800), { landscape: false, columns: screenLayout_1.PORTRAIT_COLUMNS });
});
