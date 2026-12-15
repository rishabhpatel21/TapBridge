import { describe, expect, it } from 'vitest';
import { shouldShowScrollTop } from './scrollTop';

describe('shouldShowScrollTop', () => {
  it('stays hidden near the top', () => {
    expect(shouldShowScrollTop(0, 800)).toBe(false);
    expect(shouldShowScrollTop(800, 800)).toBe(false);
  });

  it('shows once past a screen or so', () => {
    expect(shouldShowScrollTop(1000, 800)).toBe(true);
  });

  it('stays hidden when the viewport height is unknown', () => {
    expect(shouldShowScrollTop(5000, 0)).toBe(false);
  });
});
