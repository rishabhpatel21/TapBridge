import Link from 'next/link';
import { SITE_NAME, SITE_TAGLINE } from '@/config/site';
import { FOOTER_COLUMNS } from '@/content/navigation';
import { Logo } from '@/components/ui/Logo';
import styles from './SiteFooter.module.css';

const EXTERNAL = /^(https?:|mailto:)/;

export function SiteFooter() {
  const year = new Date().getFullYear();

  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.brand}>
          <Logo />
          <p className={styles.tagline}>{SITE_TAGLINE}</p>
        </div>
        <div className={styles.columns}>
          {FOOTER_COLUMNS.map((column) => (
            <nav key={column.title} aria-label={column.title}>
              <h2 className={styles.heading}>{column.title}</h2>
              <ul className={styles.list}>
                {column.links.map((link) => (
                  <li key={`${column.title}-${link.label}`}>
                    {EXTERNAL.test(link.href) ? (
                      <a href={link.href} className={styles.link} rel="noopener noreferrer">
                        {link.label}
                      </a>
                    ) : (
                      <Link href={link.href} className={styles.link}>
                        {link.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>
      <p className={styles.legal}>
        © {year} {SITE_NAME}. All rights reserved.
      </p>
    </footer>
  );
}
