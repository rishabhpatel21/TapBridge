import type { Metadata } from 'next';
import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteNav } from '@/components/layout/SiteNav';
import { Button } from '@/components/ui/Button';
import { GITHUB_URL } from '@/config/site';
import styles from './page.module.css';

export const metadata: Metadata = {
  title: 'Coming soon',
  description: 'This page is not ready yet.',
  robots: { index: false }
};

export default function ComingSoonPage() {
  return (
    <>
      <SiteNav />
      <main id="main" className={styles.main}>
        <p className={styles.eyebrow}>Coming soon</p>
        <h1 className={styles.title}>This page is on its way</h1>
        <p className={styles.body}>
          We are still writing this one. Downloads, store listings and legal pages will appear here
          once they are ready.
        </p>
        <div className={styles.actions}>
          <Button href="/" size="lg">
            Back to home
          </Button>
          <Button href={GITHUB_URL} size="lg" variant="secondary">
            Follow on GitHub
          </Button>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
