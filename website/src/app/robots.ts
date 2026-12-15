import type { MetadataRoute } from 'next';
import { COMING_SOON_PATH, getSiteUrl } from '@/config/site';

export default function robots(): MetadataRoute.Robots {
  const base = getSiteUrl();
  return {
    rules: { userAgent: '*', allow: '/', disallow: [COMING_SOON_PATH] },
    sitemap: `${base}/sitemap.xml`,
    host: base
  };
}
