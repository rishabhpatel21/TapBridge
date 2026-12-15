import { describe, expect, it } from 'vitest';
import { FINAL_SCENE, clamp01, easeInOut, pinnedProgress, sceneState } from './together';

describe('pinnedProgress', () => {
  it('is 0 while the section top is still below the viewport top', () => {
    expect(pinnedProgress(300, 2000, 800)).toBe(0);
    expect(pinnedProgress(0, 2000, 800)).toBe(0);
  });

  it('runs from 0 to 1 over the scrollable distance', () => {
    expect(pinnedProgress(-600, 2000, 800)).toBeCloseTo(0.5);
    expect(pinnedProgress(-1200, 2000, 800)).toBe(1);
    expect(pinnedProgress(-5000, 2000, 800)).toBe(1);
  });

  it('is 1 when the section is not taller than the viewport', () => {
    expect(pinnedProgress(0, 700, 800)).toBe(1);
  });
});

describe('easeInOut and clamp01', () => {
  it('keeps values in range and monotonic', () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.25)).toBeLessThan(easeInOut(0.5));
  });
});

describe('sceneState', () => {
  it('starts apart with nothing happening', () => {
    expect(sceneState(0)).toEqual({ converge: 0, tap: false, link: false, open: false });
  });

  it('has the devices together before the tap', () => {
    const state = sceneState(0.55);
    expect(state.converge).toBe(1);
    expect(state.tap).toBe(false);
  });

  it('plays tap, link and open in order', () => {
    expect(sceneState(0.6)).toMatchObject({ tap: true, link: false, open: false });
    expect(sceneState(0.75)).toMatchObject({ tap: true, link: true, open: false });
    expect(sceneState(0.9)).toMatchObject({ tap: true, link: true, open: true });
  });

  it('rewinds when scrolling back up', () => {
    expect(sceneState(0.9).open).toBe(true);
    expect(sceneState(0.3).open).toBe(false);
  });

  it('matches the final scene at the end', () => {
    expect(sceneState(1)).toEqual(FINAL_SCENE);
  });
});
