import { SiteFooter } from '@/components/layout/SiteFooter';
import { SiteNav } from '@/components/layout/SiteNav';
import { Button } from '@/components/ui/Button';
import styles from './coming-soon/page.module.css';

export default function NotFound() {
  return (
    <>
      <SiteNav />
      <main id="main" className={styles.main}>
        <p className={styles.eyebrow}>404</p>
        <h1 className={styles.title}>Page not found</h1>
        <p className={styles.body}>That link does not lead anywhere. Head back and try again.</p>
        <Button href="/" size="lg">
          Back to home
        </Button>
      </main>
      <SiteFooter />
    </>
  );
}
