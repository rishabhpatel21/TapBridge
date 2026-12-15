import { COMING_SOON_PATH, GITHUB_URL, CONTACT_EMAIL } from '@/config/site';

export interface NavLink {
  label: string;
  href: string;
}

export const NAV_LINKS: readonly NavLink[] = [
  { label: 'Features', href: '/#features' },
  { label: 'How it works', href: '/#how-it-works' },
  { label: 'Security', href: '/#security' },
  { label: 'FAQ', href: '/#faq' }
];

export interface FooterColumn {
  title: string;
  links: readonly NavLink[];
}

/** Links that are not live yet point at the coming-soon page. */
export const FOOTER_COLUMNS: readonly FooterColumn[] = [
  {
    title: 'Product',
    links: [
      { label: 'Download', href: '/#download' },
      { label: 'Features', href: '/#features' },
      { label: 'Security', href: '/#security' },
      { label: 'Source code', href: GITHUB_URL }
    ]
  },
  {
    title: 'Support',
    links: [
      { label: 'FAQ', href: '/#faq' },
      { label: 'Contact', href: `mailto:${CONTACT_EMAIL}` }
    ]
  },
  {
    title: 'Legal',
    links: [
      { label: 'Privacy', href: COMING_SOON_PATH },
      { label: 'Terms', href: COMING_SOON_PATH }
    ]
  },
  {
    title: 'Get the app',
    links: [
      { label: 'Google Play', href: COMING_SOON_PATH },
      { label: 'App Store', href: COMING_SOON_PATH },
      { label: 'Windows', href: COMING_SOON_PATH },
      { label: 'macOS', href: COMING_SOON_PATH },
      { label: 'Linux', href: COMING_SOON_PATH }
    ]
  }
];
