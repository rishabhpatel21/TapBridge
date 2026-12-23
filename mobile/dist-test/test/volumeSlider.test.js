"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const volumeSlider_1 = require("../src/services/volumeSlider");
(0, node_test_1.default)('a drag is horizontal once it moved more than 6 px sideways and more sideways than up or down', () => {
    strict_1.default.equal(volumeSlider_1.DRAG_CLAIM_DISTANCE_PX, 6);
    strict_1.default.equal((0, volumeSlider_1.isHorizontalDrag)(10, 2), true);
    strict_1.default.equal((0, volumeSlider_1.isHorizontalDrag)(-10, 2), true);
    strict_1.default.equal((0, volumeSlider_1.isHorizontalDrag)(6, 0), false);
    strict_1.default.equal((0, volumeSlider_1.isHorizontalDrag)(7, 0), true);
    strict_1.default.equal((0, volumeSlider_1.isHorizontalDrag)(0, 30), false);
    strict_1.default.equal((0, volumeSlider_1.isHorizontalDrag)(12, 12), false);
    strict_1.default.equal((0, volumeSlider_1.isHorizontalDrag)(12, -30), false);
    strict_1.default.equal((0, volumeSlider_1.isHorizontalDrag)(Number.NaN, 0), false);
});
(0, node_test_1.default)('a gesture gives no position until its own measurement has answered', () => {
    let gesture = (0, volumeSlider_1.startGesture)(1, 120);
    strict_1.default.equal((0, volumeSlider_1.gesturePageX)(gesture), null);
    gesture = (0, volumeSlider_1.moveGesture)(gesture, 150);
    gesture = (0, volumeSlider_1.moveGesture)(gesture, 180);
    strict_1.default.equal((0, volumeSlider_1.gesturePageX)(gesture), null);
    gesture = (0, volumeSlider_1.markMeasured)(gesture);
    // The newest position seen is the one used.
    strict_1.default.equal((0, volumeSlider_1.gesturePageX)(gesture), 180);
    strict_1.default.equal((0, volumeSlider_1.gesturePageX)((0, volumeSlider_1.moveGesture)(gesture, 200)), 200);
});
(0, node_test_1.default)('a new gesture starts unmeasured, whatever the last one did', () => {
    const first = (0, volumeSlider_1.markMeasured)((0, volumeSlider_1.startGesture)(1, 50));
    const second = (0, volumeSlider_1.startGesture)(2, 90);
    strict_1.default.equal((0, volumeSlider_1.gesturePageX)(first), 50);
    strict_1.default.equal((0, volumeSlider_1.gesturePageX)(second), null);
    strict_1.default.notEqual(first.id, second.id);
    strict_1.default.equal((0, volumeSlider_1.gesturePageX)(null), null);
});
