import { describe, expect, it } from 'vitest';
import { KEYBOARD_HEIGHT, KEYBOARD_UNITS, keyboardLayout, parallaxOffset } from './scene';

describe('keyboardLayout', () => {
  const keys = keyboardLayout();

  it('fits every key inside the keyboard', () => {
    for (const key of keys) {
      expect(key.x).toBeGreaterThanOrEqual(0);
      expect(key.x + key.width).toBeLessThanOrEqual(KEYBOARD_UNITS + 1e-9);
      expect(key.y + key.height).toBeLessThanOrEqual(KEYBOARD_HEIGHT + 1e-9);
    }
  });

  it('fills each row edge to edge', () => {
    const rows = new Map<number, number>();
    for (const key of keys) rows.set(key.y, (rows.get(key.y) ?? 0) + key.width);
    expect(rows.size).toBe(6);
    for (const total of rows.values()) expect(total).toBeCloseTo(KEYBOARD_UNITS);
  });

  it('has a wide space bar', () => {
    expect(Math.max(...keys.map((key) => key.width))).toBeGreaterThanOrEqual(6);
  });
});

describe('parallaxOffset', () => {
  it('does not move before scrolling or when scrolled above the top', () => {
    expect(parallaxOffset(0, 0.1, 40)).toBe(0);
    expect(parallaxOffset(-50, 0.1, 40)).toBe(0);
  });

  it('moves a fraction of the scroll distance', () => {
    expect(parallaxOffset(200, 0.1, 40)).toBeCloseTo(20);
  });

  it('caps the drift', () => {
    expect(parallaxOffset(5000, 0.1, 40)).toBe(40);
  });
});
