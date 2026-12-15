import type { MetadataRoute } from 'next';
import { COMING_SOON_PATH, getSiteUrl } from '@/config/site';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = getSiteUrl();
  return [
    { url: `${base}/`, changeFrequency: 'monthly', priority: 1 },
    { url: `${base}${COMING_SOON_PATH}`, changeFrequency: 'yearly', priority: 0.2 }
  ];
}
