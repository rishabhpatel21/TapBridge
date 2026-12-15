import { describe, expect, it } from 'vitest';
import { fanPose, ringOffset, wrapIndex } from './fan';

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
