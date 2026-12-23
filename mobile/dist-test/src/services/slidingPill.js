"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.equalSlot = exports.pillTarget = void 0;
/** The slot the pill sits in for the active key, or null until that tab has been measured. */
const pillTarget = (layouts, activeKey) => {
    if (activeKey === null)
        return null;
    const layout = layouts[activeKey];
    if (!layout || !Number.isFinite(layout.x) || !Number.isFinite(layout.width))
        return null;
    if (layout.width <= 0)
        return null;
    return { x: layout.x, width: layout.width };
};
exports.pillTarget = pillTarget;
/** Equal halves of a switch: the slot of option `index` out of `count` in a track `trackWidth` wide. */
const equalSlot = (index, count, trackWidth) => {
    if (count <= 0 || trackWidth <= 0 || index < 0 || index >= count)
        return null;
    const width = trackWidth / count;
    return { x: width * index, width };
};
exports.equalSlot = equalSlot;
