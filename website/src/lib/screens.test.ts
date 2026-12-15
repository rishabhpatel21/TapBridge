import { describe, expect, it } from 'vitest';
import { lightVariant } from './screens';

describe('lightVariant', () => {
  it('inserts -light before the extension', () => {
    expect(lightVariant('/screens/home.webp')).toBe('/screens/home-light.webp');
  });

  it('leaves other extensions alone', () => {
    expect(lightVariant('/screens/home.png')).toBe('/screens/home.png');
  });
});
