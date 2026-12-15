import { describe, expect, it } from 'vitest';
import {
  HOLD_RATIO,
  SETTLE_EPSILON,
  easeInOut,
  pinnedProgress,
  restProgress,
  smoothProgress,
  stepFrame,
  swipeFrame,
  type Pose
} from './steps';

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

describe('smoothProgress', () => {
  it('moves toward the target without overshooting', () => {
    const next = smoothProgress(0, 1, 16);
    expect(next).toBeGreaterThan(0);
    expect(next).toBeLessThan(1);
  });

  it('covers the same ground in the same time at different frame rates', () => {
    let at60 = 0;
    for (let i = 0; i < 12; i += 1) at60 = smoothProgress(at60, 1, 1000 / 60);
    let at120 = 0;
    for (let i = 0; i < 24; i += 1) at120 = smoothProgress(at120, 1, 1000 / 120);
    expect(at60).toBeCloseTo(at120, 2);
  });

  it('works backwards and snaps to the target once close', () => {
    expect(smoothProgress(1, 0, 16)).toBeLessThan(1);
    expect(smoothProgress(1 - SETTLE_EPSILON / 2, 1, 16)).toBe(1);
  });

  it('does not move when no time has passed', () => {
    expect(smoothProgress(0.2, 1, 0)).toBe(0.2);
    expect(smoothProgress(0.2, 1, -5)).toBe(0.2);
  });
});

describe('swipeFrame', () => {
  it('rests exactly on each slide', () => {
    for (let slide = 0; slide < POSES.length; slide++) {
      const frame = swipeFrame(slide, POSES);
      expect(frame.index).toBe(slide);
      expect(frame.flip).toBe(0);
      expect(frame.pose).toEqual(POSES[slide]);
    }
  });

  it('turns through the whole gap and swaps the screen halfway', () => {
    expect(swipeFrame(0.25, POSES).index).toBe(0);
    expect(swipeFrame(0.75, POSES).index).toBe(1);
    const mid = swipeFrame(0.5, POSES);
    expect(mid.flip).toBe(0.5);
    // Halfway through a full turn from -14 to 12 + 360 degrees.
    expect(mid.pose.yaw).toBeCloseTo(179, 5);
  });

  it('clamps outside the slides and copes with no poses', () => {
    expect(swipeFrame(-3, POSES).index).toBe(0);
    expect(swipeFrame(99, POSES).index).toBe(POSES.length - 1);
    expect(swipeFrame(1, []).index).toBe(0);
  });
});
