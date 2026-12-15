import { useId } from 'react';
import Link from 'next/link';
import { SITE_NAME } from '@/config/site';
import styles from './Logo.module.css';

interface LogoMarkProps {
  size?: number;
}

/** Orbit Phone: a phone inside a connection ring, with a tap ripple. */
export function LogoMark({ size = 32 }: LogoMarkProps) {
  const id = useId();
  const ref = (name: string) => `url(#${id}${name})`;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className={styles.mark}>
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f1ffe4" />
          <stop offset=".45" stopColor="#dbfac4" />
          <stop offset="1" stopColor="#7fd957" />
        </linearGradient>
        <linearGradient id={`${id}d`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d2a17" />
          <stop offset="1" stopColor="#070907" />
        </linearGradient>
        <radialGradient id={`${id}g`} cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#b6f58a" stopOpacity=".55" />
          <stop offset="1" stopColor="#b6f58a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".35" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="18" fill={ref('d')} />
      <rect
        x=".75"
        y=".75"
        width="62.5"
        height="62.5"
        rx="17.3"
        fill="none"
        stroke="#dbfac4"
        strokeOpacity=".28"
        strokeWidth="1.5"
      />
      <rect width="64" height="30" rx="18" fill={ref('s')} opacity=".35" />
      <ellipse cx="32" cy="32" rx="26" ry="26" fill={ref('g')} />
      <g fill="none" stroke="#dbfac4" strokeLinecap="round">
        <circle cx="32" cy="32" r="22" strokeWidth="2" strokeOpacity=".35" />
        <path d="M32 10A22 22 0 0 1 54 32" strokeWidth="3.2" stroke={ref('m')} />
        <path d="M32 54A22 22 0 0 1 10 32" strokeWidth="3.2" stroke={ref('m')} />
      </g>
      <rect
        x="24"
        y="18"
        width="16"
        height="28"
        rx="5"
        fill="none"
        stroke={ref('m')}
        strokeWidth="3"
      />
      <circle cx="32" cy="38" r="3.4" fill="#f1ffe4" />
      <circle
        cx="32"
        cy="38"
        r="7"
        fill="none"
        stroke="#dbfac4"
        strokeOpacity=".45"
        strokeWidth="1.4"
      />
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
