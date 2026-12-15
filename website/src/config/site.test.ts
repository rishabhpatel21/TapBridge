import { describe, expect, it } from 'vitest';
import { getSiteUrl } from './site';

describe('getSiteUrl', () => {
  it('falls back to localhost when unset or blank', () => {
    expect(getSiteUrl({})).toBe('http://localhost:3000');
    expect(getSiteUrl({ NEXT_PUBLIC_SITE_URL: '  ' })).toBe('http://localhost:3000');
  });

  it('strips trailing slashes', () => {
    expect(getSiteUrl({ NEXT_PUBLIC_SITE_URL: 'https://example.com//' })).toBe(
      'https://example.com'
    );
  });
});
