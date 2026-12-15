import type { FaqItem } from '@/content/faq';
import { GITHUB_URL, SITE_DESCRIPTION, SITE_NAME } from '@/config/site';

type JsonLd = Record<string, unknown>;

const SCHEMA_CONTEXT = 'https://schema.org';

/** Site-wide identity: what the site is and who publishes it. */
export function websiteJsonLd(siteUrl: string): JsonLd {
  return {
    '@context': SCHEMA_CONTEXT,
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${siteUrl}/#website`,
        url: `${siteUrl}/`,
        name: SITE_NAME,
        description: SITE_DESCRIPTION,
        inLanguage: 'en',
        publisher: { '@id': `${siteUrl}/#organization` }
      },
      {
        '@type': 'Organization',
        '@id': `${siteUrl}/#organization`,
        name: SITE_NAME,
        url: `${siteUrl}/`,
        logo: `${siteUrl}/icon.svg`,
        sameAs: [GITHUB_URL]
      }
    ]
  };
}

/** The product itself. No ratings or reviews: none exist yet. */
export function softwareJsonLd(siteUrl: string): JsonLd {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'SoftwareApplication',
    '@id': `${siteUrl}/#software`,
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    url: `${siteUrl}/`,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Windows, macOS, Linux, Android, iOS',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    featureList: [
      'Pair a phone with a QR code',
      'Open apps and websites on your PC from your phone',
      'Works over your local network with no account',
      'Encrypted, certificate-pinned connection with per-phone keys'
    ],
    isAccessibleForFree: true
  };
}

/** Rich-result markup for the FAQ. Answers must match what the page shows. */
export function faqJsonLd(items: readonly FaqItem[]): JsonLd {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'FAQPage',
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: { '@type': 'Answer', text: item.answer }
    }))
  };
}

/** Serialise for an inline script tag. Escapes `<` so content can never close the tag. */
export function serializeJsonLd(data: JsonLd): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
