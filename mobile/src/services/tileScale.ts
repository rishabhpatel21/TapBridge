/** A size in dp multiplied by a tile scale and rounded; the scale is 1 on phones. */
export const scaled = (value: number, scale: number): number =>
  Number.isFinite(scale) && scale > 0 ? Math.round(value * scale) : value;
