"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const slidingPill_1 = require("../src/services/slidingPill");
(0, node_test_1.default)('the pill sits in the measured slot of the active tab', () => {
    const layouts = { a: { x: 4, width: 80 }, b: { x: 84, width: 100 } };
    strict_1.default.deepEqual((0, slidingPill_1.pillTarget)(layouts, 'b'), { x: 84, width: 100 });
});
(0, node_test_1.default)('no pill until the active tab is measured, or when nothing is active', () => {
    strict_1.default.equal((0, slidingPill_1.pillTarget)({}, 'a'), null);
    strict_1.default.equal((0, slidingPill_1.pillTarget)({ a: { x: 0, width: 80 } }, null), null);
    strict_1.default.equal((0, slidingPill_1.pillTarget)({ a: { x: 0, width: 0 } }, 'a'), null);
    strict_1.default.equal((0, slidingPill_1.pillTarget)({ a: { x: Number.NaN, width: 40 } }, 'a'), null);
});
(0, node_test_1.default)('a switch splits its track into equal slots', () => {
    strict_1.default.deepEqual((0, slidingPill_1.equalSlot)(0, 2, 200), { x: 0, width: 100 });
    strict_1.default.deepEqual((0, slidingPill_1.equalSlot)(1, 2, 200), { x: 100, width: 100 });
    strict_1.default.equal((0, slidingPill_1.equalSlot)(2, 2, 200), null);
    strict_1.default.equal((0, slidingPill_1.equalSlot)(0, 2, 0), null);
    strict_1.default.equal((0, slidingPill_1.equalSlot)(-1, 2, 200), null);
});
