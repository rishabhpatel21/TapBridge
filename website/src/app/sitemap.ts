import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/config/site';

/** Only indexable pages belong here. The coming-soon page is noindex, so it is left out. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${getSiteUrl()}/`, lastModified: new Date(), changeFrequency: 'weekly', priority: 1 }
  ];
}
