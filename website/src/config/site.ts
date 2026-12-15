/** Central, typed site configuration. Change values here, not in components. */

export const SITE_NAME = 'TapBridge';
export const SITE_TITLE = 'TapBridge: open any app on your PC from your phone';
export const SITE_KEYWORDS = [
  'phone remote for PC',
  'launch PC apps from phone',
  'control PC from phone',
  'open apps on computer from phone',
  'QR code pairing',
  'local network PC launcher',
  'Windows macOS Linux phone launcher',
  'private PC remote no account',
  'TapBridge'
] as const;
export const SITE_TAGLINE = 'Open any app on your PC from your phone. Private by design.';
export const SITE_DESCRIPTION =
  'Pair your phone once with a QR code, then open any app on your computer from a home screen of tiles you choose. Private, fast, no account.';

export const GITHUB_URL = 'https://github.com/rishabhpatel21/TapBridge';

/**
 * Public contact address shown in the footer.
 * Kept in one place so the footer and contact links stay in sync.
 */
export const CONTACT_EMAIL = 'rishabhpatel21.work@gmail.com';

export const COMING_SOON_PATH = '/coming-soon';

const FALLBACK_SITE_URL = 'http://localhost:3000';

/**
 * Absolute site URL used for canonical links, the sitemap and social previews.
 * Order: NEXT_PUBLIC_SITE_URL, then Vercel's production host, then localhost.
 */
export function getSiteUrl(env: Record<string, string | undefined> = process.env): string {
  const explicit = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const vercelHost = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelHost) return `https://${vercelHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  return FALLBACK_SITE_URL;
}

/** Feature flags for sections that are built but not published yet. */
export const FEATURE_FLAGS = {
  /** Early-feedback quotes. Needs real quotes before it goes live. */
  showFeedback: false
} as const;
