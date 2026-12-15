/** Pure helpers for the hero device scene. */

export interface KeyRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Width of every keyboard row, in key units. */
export const KEYBOARD_UNITS = 15;
const FUNCTION_ROW_HEIGHT = 0.62;
const KEY_ROW_HEIGHT = 1;

/** Key widths per row, in key units. Each row adds up to KEYBOARD_UNITS. */
const KEYBOARD_ROWS: ReadonlyArray<{ height: number; widths: readonly number[] }> = [
  { height: FUNCTION_ROW_HEIGHT, widths: Array(13).fill(1.0).concat([2]) },
  { height: KEY_ROW_HEIGHT, widths: [...Array(13).fill(1), 2] },
  { height: KEY_ROW_HEIGHT, widths: [1.5, ...Array(12).fill(1), 1.5] },
  { height: KEY_ROW_HEIGHT, widths: [1.75, ...Array(11).fill(1), 2.25] },
  { height: KEY_ROW_HEIGHT, widths: [2.25, ...Array(10).fill(1), 2.75] },
  { height: KEY_ROW_HEIGHT, widths: [1, 1, 1, 1.25, 6.5, 1.25, 1, 1, 1] }
];

/** Total height of the keyboard in key units. */
export const KEYBOARD_HEIGHT = KEYBOARD_ROWS.reduce((sum, row) => sum + row.height, 0);

/** Lays out a MacBook-style keyboard as rectangles in key units. */
export function keyboardLayout(): KeyRect[] {
  const keys: KeyRect[] = [];
  let y = 0;
  for (const row of KEYBOARD_ROWS) {
    let x = 0;
    for (const width of row.widths) {
      keys.push({ x, y, width, height: row.height });
      x += width;
    }
    y += row.height;
  }
  return keys;
}

/**
 * Vertical drift for a layer as the page scrolls. `rate` is the fraction of the scroll distance
 * the layer moves, and the result is capped so layers never wander far.
 */
export function parallaxOffset(scrollY: number, rate: number, maxPx: number): number {
  if (scrollY <= 0) return 0;
  return Math.min(maxPx, scrollY * rate);
}
