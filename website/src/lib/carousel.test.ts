import { describe, expect, it } from 'vitest';
import { centeredScrollLeft, nearestIndex } from './carousel';

describe('nearestIndex', () => {
  const centers = [100, 400, 700];

  it('picks the slide closest to the viewport centre', () => {
    expect(nearestIndex(centers, 90)).toBe(0);
    expect(nearestIndex(centers, 260)).toBe(1);
    expect(nearestIndex(centers, 5000)).toBe(2);
  });

  it('returns 0 for an empty list and prefers the first on a tie', () => {
    expect(nearestIndex([], 50)).toBe(0);
    expect(nearestIndex(centers, 250)).toBe(0);
  });
});

describe('centeredScrollLeft', () => {
  it('centres the slide in the viewport', () => {
    expect(centeredScrollLeft(600, 300, 400)).toBe(550);
  });

  it('never goes below zero', () => {
    expect(centeredScrollLeft(20, 300, 400)).toBe(0);
  });
});
