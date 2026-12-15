import { describe, expect, it } from 'vitest';
import {
  circleAt,
  frameAround,
  geometryDistance,
  lerpGeometry,
  parseRadiusPx,
  resolveCursorTarget,
  type CursorSource
} from './cursor';

function fake(
  attrs: Record<string, string>,
  matches: string[],
  parent?: CursorSource
): CursorSource {
  const self: CursorSource = {
    getAttribute: (name) => attrs[name] ?? null,
    closest: (selector) => {
      if (matches.includes(selector)) return self;
      return parent ? parent.closest(selector) : null;
    }
  };
  return self;
}

describe('resolveCursorTarget', () => {
  it('is default with no element or nothing special', () => {
    expect(resolveCursorTarget(null)).toEqual({ mode: 'default' });
    expect(resolveCursorTarget(fake({}, []))).toEqual({ mode: 'default' });
  });

  it('uses the drag label, defaulting to "Drag"', () => {
    const stage = fake({ 'data-cursor': 'drag', 'data-cursor-label': 'Swipe' }, ['[data-cursor]']);
    expect(resolveCursorTarget(fake({}, [], stage))).toEqual({ mode: 'drag', label: 'Swipe' });
    const bare = fake({ 'data-cursor': 'drag' }, ['[data-cursor]']);
    expect(resolveCursorTarget(bare)).toEqual({ mode: 'drag', label: 'Drag' });
  });

  it('frames explicit frame targets', () => {
    const card = fake({ 'data-cursor': 'frame' }, ['[data-cursor]']);
    const result = resolveCursorTarget(fake({}, [], card));
    expect(result.mode).toBe('frame');
  });

  it('frames clickable elements and carries their label', () => {
    const button = fake({ 'data-cursor-label': 'Tap' }, [
      'a[href], button:not(:disabled), summary, [role="tab"]'
    ]);
    const result = resolveCursorTarget(button);
    expect(result).toMatchObject({ mode: 'frame', label: 'Tap' });
  });

  it('lets an explicit drag area win over a button inside it', () => {
    const stage = fake({ 'data-cursor': 'drag' }, ['[data-cursor]']);
    const inner = fake({}, ['a[href], button:not(:disabled), summary, [role="tab"]'], stage);
    expect(resolveCursorTarget(inner).mode).toBe('drag');
  });
});

describe('geometry', () => {
  it('centres a circle on the pointer', () => {
    expect(circleAt(100, 50, 34)).toEqual({ x: 83, y: 33, width: 34, height: 34, radius: 17 });
  });

  it('frames a rect with padding and a grown radius, capped at a pill', () => {
    const frame = frameAround({ left: 10, top: 20, width: 100, height: 40 }, 16, 6);
    expect(frame).toEqual({ x: 4, y: 14, width: 112, height: 52, radius: 22 });
    expect(frameAround({ left: 0, top: 0, width: 40, height: 20 }, 999, 6).radius).toBe(16);
  });

  it('interpolates and measures distance', () => {
    const a = circleAt(0, 0, 34);
    const b = circleAt(100, 0, 84);
    expect(geometryDistance(a, a)).toBe(0);
    expect(lerpGeometry(a, b, 1)).toEqual(b);
    expect(lerpGeometry(a, b, 0.5).width).toBe(59);
  });

  it('parses radii defensively', () => {
    expect(parseRadiusPx('16px')).toBe(16);
    expect(parseRadiusPx('')).toBe(0);
    expect(parseRadiusPx('auto')).toBe(0);
  });
});
