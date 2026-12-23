"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.scaled = void 0;
/** A size in dp multiplied by a tile scale and rounded; the scale is 1 on phones. */
const scaled = (value, scale) => Number.isFinite(scale) && scale > 0 ? Math.round(value * scale) : value;
exports.scaled = scaled;
