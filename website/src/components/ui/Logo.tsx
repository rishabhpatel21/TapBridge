import Link from 'next/link';
import { SITE_NAME } from '@/config/site';
import styles from './Logo.module.css';

interface LogoMarkProps {
  size?: number;
}

export function LogoMark({ size = 32 }: LogoMarkProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={styles.mark}>
      <rect width="32" height="32" rx="9" fill="var(--color-accent)" />
      <path
        d="M7 20c2.5-7 15.5-7 18 0"
        fill="none"
        stroke="var(--color-on-accent)"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="16" cy="21.5" r="2.4" fill="var(--color-on-accent)" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link href="/" className={styles.logo} aria-label={`${SITE_NAME} home`}>
      <LogoMark />
      <span className={styles.name}>{SITE_NAME}</span>
    </Link>
  );
}
