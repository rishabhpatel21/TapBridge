import { describe, expect, it } from 'vitest';
import {
  clampUnit,
  easeToward,
  fanPose,
  pointerOffset,
  ringOffset,
  scrollProgress,
  swipeStep,
  wrapIndex
} from './fan';

describe('ringOffset', () => {
  it('is zero for the active card', () => {
    expect(ringOffset(2, 2, 5)).toBe(0);
  });

  it('takes the shortest way around the ring', () => {
    expect(ringOffset(4, 0, 5)).toBe(-1);
    expect(ringOffset(0, 4, 5)).toBe(1);
    expect(ringOffset(3, 0, 5)).toBe(-2);
    expect(ringOffset(2, 0, 5)).toBe(2);
  });

  it('handles an empty ring', () => {
    expect(ringOffset(0, 0, 0)).toBe(0);
  });
});

describe('fanPose', () => {
  it('keeps the active card flat, full size and in front', () => {
    const pose = fanPose(1, 1, 5);
    expect(pose).toMatchObject({ x: 0, rotateDeg: 0, scale: 1, opacity: 1, zIndex: 5 });
  });

  it('fans neighbours outward, smaller and behind', () => {
    const left = fanPose(0, 1, 5);
    const right = fanPose(2, 1, 5);
    expect(left.rotateDeg).toBeLessThan(0);
    expect(right.rotateDeg).toBeGreaterThan(0);
    expect(right.scale).toBeLessThan(1);
    expect(right.zIndex).toBeLessThan(5);
  });

  it('never drops below the minimum opacity', () => {
    expect(fanPose(0, 3, 9).opacity).toBeGreaterThanOrEqual(0.35);
  });
});

describe('wrapIndex', () => {
  it('wraps both directions', () => {
    expect(wrapIndex(5, 5)).toBe(0);
    expect(wrapIndex(-1, 5)).toBe(4);
  });
});

describe('pointerOffset', () => {
  const rect = { left: 100, top: 100, width: 200, height: 100 };

  it('is zero at the centre and +-1 at the edges', () => {
    expect(pointerOffset(200, 150, rect)).toEqual({ x: 0, y: 0 });
    expect(pointerOffset(300, 200, rect)).toEqual({ x: 1, y: 1 });
    expect(pointerOffset(100, 100, rect)).toEqual({ x: -1, y: -1 });
  });

  it('clamps outside the rect and survives an empty rect', () => {
    expect(pointerOffset(900, -900, rect)).toEqual({ x: 1, y: -1 });
    expect(pointerOffset(1, 1, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0, y: 0 });
    expect(clampUnit(5)).toBe(1);
  });
});

describe('scrollProgress', () => {
  it('runs from 0 (below the fold) to 1 (scrolled into place)', () => {
    expect(scrollProgress(1000, 1000)).toBe(0);
    expect(scrollProgress(500, 1000)).toBeCloseTo(1);
    expect(scrollProgress(700, 1000)).toBeCloseTo(0.5);
    expect(scrollProgress(-400, 1000)).toBe(1);
  });

  it('treats a zero-height viewport as finished', () => {
    expect(scrollProgress(10, 0)).toBe(1);
  });
});

describe('swipeStep', () => {
  it('ignores small movements and maps direction', () => {
    expect(swipeStep(10, 50)).toBe(0);
    expect(swipeStep(-80, 50)).toBe(1);
    expect(swipeStep(80, 50)).toBe(-1);
  });
});

describe('fractional positions', () => {
  it('is continuous between two cards', () => {
    expect(ringOffset(1, 0.5, 5)).toBeCloseTo(0.5);
    expect(ringOffset(0, 0.5, 5)).toBeCloseTo(-0.5);
  });

  it('fades cards out at the far edge of the ring', () => {
    expect(fanPose(2, 0, 5).opacity).toBeGreaterThan(0);
    expect(fanPose(2.5, 0, 5).opacity).toBe(0);
    expect(fanPose(2, 0, 5).opacity).toBeCloseTo(0.6);
  });
});

describe('easeToward', () => {
  it('moves part of the way, then snaps when close', () => {
    expect(easeToward(0, 10, 0.5)).toBe(5);
    expect(easeToward(9.9995, 10, 0.5)).toBe(10);
  });
});
