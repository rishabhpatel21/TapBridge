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

  it('prefers the explicit URL over the Vercel host', () => {
    expect(
      getSiteUrl({ NEXT_PUBLIC_SITE_URL: 'https://a.com', VERCEL_PROJECT_PRODUCTION_URL: 'b.app' })
    ).toBe('https://a.com');
  });

  it('uses the Vercel production host when no explicit URL is set', () => {
    expect(getSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: 'tapbridge.vercel.app/' })).toBe(
      'https://tapbridge.vercel.app'
    );
    expect(getSiteUrl({ VERCEL_PROJECT_PRODUCTION_URL: 'https://tapbridge.app' })).toBe(
      'https://tapbridge.app'
    );
  });
});
