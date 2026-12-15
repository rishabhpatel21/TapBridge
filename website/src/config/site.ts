/** Central, typed site configuration. Change values here, not in components. */

export const SITE_NAME = 'TapBridge';
export const SITE_TAGLINE = 'Open any app on your PC from your phone. Private by design.';
export const SITE_DESCRIPTION =
  'Pair your phone once with a QR code, then open any app on your computer from a home screen of tiles you choose. Private, fast, no account.';

export const GITHUB_URL = 'https://github.com/rishabhpatel21/TapBridge';

/**
 * Placeholder until the real address is provided. Replace before launch.
 * Kept in one place so the footer and contact links stay in sync.
 */
export const CONTACT_EMAIL = 'hello@example.com';

export const COMING_SOON_PATH = '/coming-soon';

const FALLBACK_SITE_URL = 'http://localhost:3000';

/** Absolute site URL used for metadata. Optional: there is no domain yet. */
export function getSiteUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) return FALLBACK_SITE_URL;
  return raw.replace(/\/+$/, '');
}

/** Feature flags for sections that are built but not published yet. */
export const FEATURE_FLAGS = {
  /** Early-feedback quotes. Needs real quotes before it goes live. */
  showFeedback: false
} as const;
