import { describe, expect, it } from 'vitest';
import {
  HOLD_RATIO,
  SETTLE_EPSILON,
  easeInOut,
  pinnedProgress,
  restProgress,
  screensBefore,
  smoothProgress,
  stepLengths,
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

describe('steps with several screens', () => {
  const COUNTS = [3, 1, 2];
  const total = stepLengths(COUNTS).reduce((sum, length) => sum + length, 0);
  const at = (units: number) => units / total;

  it('gives a step more scroll for each extra screen', () => {
    const [long, short, medium] = stepLengths(COUNTS);
    expect(long).toBeGreaterThan(medium ?? 0);
    expect(medium).toBeGreaterThan(short ?? 0);
    expect(stepLengths([1])[0]).toBeCloseTo(1, 10);
  });

  it('shows each screen in turn while the phone rests', () => {
    expect(stepFrame(at(0.1), POSES, COUNTS).sub).toBe(0);
    expect(stepFrame(at(HOLD_RATIO + 0.1), POSES, COUNTS).sub).toBe(1);
    expect(stepFrame(at(2 * HOLD_RATIO + 0.1), POSES, COUNTS).sub).toBe(2);
    const resting = stepFrame(at(2 * HOLD_RATIO + 0.1), POSES, COUNTS);
    expect(resting.index).toBe(0);
    expect(resting.flip).toBe(0);
    expect(resting.pose).toEqual(POSES[0]);
  });

  it('finishes the last screen before the phone turns, then starts the next step on its first', () => {
    const turning = stepFrame(at(3 * HOLD_RATIO + 0.1), POSES, COUNTS);
    expect(turning.flip).toBeGreaterThan(0);
    expect(turning.index).toBe(0);
    expect(turning.sub).toBe(2);
    const landed = stepFrame(at(stepLengths(COUNTS)[0] ?? 0) + 0.0001, POSES, COUNTS);
    expect(landed.index).toBe(1);
    expect(landed.sub).toBe(0);
    expect(landed.flip).toBe(0);
  });

  it('switches to the next steps first screen halfway through the turn', () => {
    const base = 3 * HOLD_RATIO;
    const after = stepFrame(at(base + (1 - HOLD_RATIO) * 0.6), POSES, COUNTS);
    expect(after.index).toBe(1);
    expect(after.sub).toBe(0);
  });

  it('rests on the last screen of the last step at the end', () => {
    const end = stepFrame(1, POSES, COUNTS);
    expect(end.index).toBe(2);
    expect(end.sub).toBe(1);
  });

  it('lands each dash inside the first screen of its step', () => {
    for (let index = 0; index < POSES.length; index += 1) {
      const frame = stepFrame(restProgress(index, POSES.length, COUNTS), POSES, COUNTS);
      expect(frame.index).toBe(index);
      expect(frame.sub).toBe(0);
      expect(frame.flip).toBe(0);
    }
  });

  it('counts the screens before a step, treating an empty step as one', () => {
    expect(screensBefore(0, COUNTS)).toBe(0);
    expect(screensBefore(2, COUNTS)).toBe(4);
    expect(screensBefore(2, [0, 0, 1])).toBe(2);
  });
});
