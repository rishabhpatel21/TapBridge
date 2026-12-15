import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import {
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  SITE_NAME,
  SITE_TAGLINE,
  SITE_TITLE,
  getSiteUrl
} from '@/config/site';
import { PRE_PAINT_SCRIPT } from '@/lib/theme';
import { InputModality } from '@/components/layout/InputModality';
import { CustomCursor } from '@/components/layout/CustomCursor';
import { ScrollToTop } from '@/components/layout/ScrollToTop';
import { PageLoader } from '@/components/layout/PageLoader';
import { geist, geistMono } from './fonts';
import '@/styles/globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: { default: SITE_TITLE, template: `%s | ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: [...SITE_KEYWORDS],
  category: 'technology',
  alternates: { canonical: '/' },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1 }
  },
  openGraph: {
    type: 'website',
    url: '/',
    siteName: SITE_NAME,
    locale: 'en_US',
    title: SITE_TITLE,
    description: SITE_TAGLINE
  },
  twitter: { card: 'summary_large_image', title: SITE_TITLE, description: SITE_TAGLINE },
  formatDetection: { telephone: false, email: false, address: false }
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#080808' },
    { media: '(prefers-color-scheme: light)', color: '#faf9f5' }
  ]
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="dark"
      className={`${geist.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRE_PAINT_SCRIPT }} />
      </head>
      <body>
        {/* Analytics is intentionally not wired yet. Add the provider script here when chosen. */}
        <InputModality />
        <CustomCursor />
        <PageLoader />
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        {children}
        <ScrollToTop />
      </body>
    </html>
  );
}
