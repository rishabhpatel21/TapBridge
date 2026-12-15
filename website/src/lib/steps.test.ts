import { describe, expect, it } from 'vitest';
import { HOLD_RATIO, easeInOut, pinnedProgress, restProgress, stepFrame, type Pose } from './steps';

const POSES: Pose[] = [
  { yaw: -14, pitch: 6, roll: -2 },
  { yaw: 12, pitch: 4, roll: 0 },
  { yaw: -6, pitch: 6, roll: 1 }
];

describe('pinnedProgress', () => {
  it('is 0 at the top and 1 at the end of the pinned range', () => {
    expect(pinnedProgress(0, 2000, 800)).toBe(0);
    expect(pinnedProgress(-1200, 2000, 800)).toBe(1);
    expect(pinnedProgress(-600, 2000, 800)).toBe(0.5);
  });

  it('clamps outside the range and handles a section shorter than the viewport', () => {
    expect(pinnedProgress(300, 2000, 800)).toBe(0);
    expect(pinnedProgress(-5000, 2000, 800)).toBe(1);
    expect(pinnedProgress(0, 500, 800)).toBe(1);
  });
});

describe('easeInOut', () => {
  it('runs from 0 to 1 and is 0.5 in the middle', () => {
    expect(easeInOut(0)).toBe(0);
    expect(easeInOut(1)).toBe(1);
    expect(easeInOut(0.5)).toBe(0.5);
    expect(easeInOut(-3)).toBe(0);
  });
});

describe('stepFrame', () => {
  it('rests at the first pose at the start', () => {
    const frame = stepFrame(0, POSES);
    expect(frame.index).toBe(0);
    expect(frame.pose).toEqual(POSES[0]);
    expect(frame.flip).toBe(0);
  });

  it('holds still for the first part of a step', () => {
    const frame = stepFrame((HOLD_RATIO - 0.05) / POSES.length, POSES);
    expect(frame.index).toBe(0);
    expect(frame.pose).toEqual(POSES[0]);
  });

  it('turns and switches step halfway through the flip', () => {
    const before = stepFrame((0 + HOLD_RATIO + (1 - HOLD_RATIO) * 0.45) / POSES.length, POSES);
    const after = stepFrame((0 + HOLD_RATIO + (1 - HOLD_RATIO) * 0.55) / POSES.length, POSES);
    expect(before.index).toBe(0);
    expect(after.index).toBe(1);
    expect(before.pose.yaw).toBeGreaterThan(90);
    expect(after.pose.yaw).toBeLessThan(270);
  });

  it('lands on the next pose, one full turn on, as the next step begins', () => {
    const frame = stepFrame(0.999 / POSES.length, POSES);
    expect(frame.pose.yaw).toBeCloseTo(12 + 360, 0);
    expect(stepFrame(1 / POSES.length, POSES).pose.yaw).toBe(12);
  });

  it('stays on the last pose at the end', () => {
    const frame = stepFrame(1, POSES);
    expect(frame.index).toBe(2);
    expect(frame.pose).toEqual(POSES[2]);
  });

  it('clamps progress outside 0 to 1 and copes with no poses', () => {
    expect(stepFrame(-4, POSES).index).toBe(0);
    expect(stepFrame(9, POSES).index).toBe(2);
    expect(stepFrame(0.5, []).index).toBe(0);
  });
});

describe('restProgress', () => {
  it('lands inside the resting part of each step', () => {
    for (let index = 0; index < POSES.length; index += 1) {
      const frame = stepFrame(restProgress(index, POSES.length), POSES);
      expect(frame.index).toBe(index);
      expect(frame.flip).toBe(0);
    }
  });

  it('is 0 for no steps', () => {
    expect(restProgress(0, 0)).toBe(0);
  });
});
