import { describe, expect, it } from 'vitest';
import { splitSentences, stepIndex } from './faq';

describe('splitSentences', () => {
  it('splits on sentence ends and trims', () => {
    expect(splitSentences('No. You pair by QR.  Nothing is stored.')).toEqual([
      'No.',
      'You pair by QR.',
      'Nothing is stored.'
    ]);
  });

  it('keeps a single sentence and drops empty input', () => {
    expect(splitSentences('Yes, it is free')).toEqual(['Yes, it is free']);
    expect(splitSentences('   ')).toEqual([]);
  });
});

describe('stepIndex', () => {
  it('moves one step and clamps at both ends', () => {
    expect(stepIndex(2, 1, 5)).toBe(3);
    expect(stepIndex(2, -1, 5)).toBe(1);
    expect(stepIndex(4, 1, 5)).toBe(4);
    expect(stepIndex(0, -1, 5)).toBe(0);
  });

  it('starts from the first or last question when none is open', () => {
    expect(stepIndex(null, 1, 5)).toBe(0);
    expect(stepIndex(null, -1, 5)).toBe(4);
  });

  it('handles an empty list', () => {
    expect(stepIndex(null, 1, 0)).toBe(0);
  });
});
