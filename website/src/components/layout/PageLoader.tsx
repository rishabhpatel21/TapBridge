'use client';

import { useEffect, useState } from 'react';
import { SITE_NAME } from '@/config/site';
import { LOADER_SEEN_KEY } from '@/lib/theme';
import { LogoMark } from '@/components/ui/Logo';
import styles from './PageLoader.module.css';

const LOADER_DURATION_MS = 1400;
const FADE_OUT_MS = 500;

type Phase = 'show' | 'leaving' | 'gone';

/** Brief branded intro, shown once per browser session. */
export function PageLoader() {
  const [phase, setPhase] = useState<Phase>('show');

  useEffect(() => {
    try {
      sessionStorage.setItem(LOADER_SEEN_KEY, '1');
    } catch {
      /* ignore: the loader may then show again on the next visit */
    }
    const leave = window.setTimeout(() => setPhase('leaving'), LOADER_DURATION_MS);
    const remove = window.setTimeout(() => setPhase('gone'), LOADER_DURATION_MS + FADE_OUT_MS);
    return () => {
      window.clearTimeout(leave);
      window.clearTimeout(remove);
    };
  }, []);

  if (phase === 'gone') return null;

  return (
    <div
      className={`${styles.loader} ${phase === 'leaving' ? styles.leaving : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className={styles.stage}>
        <span className={`${styles.ring} ${styles.ringOuter}`} />
        <span className={`${styles.ring} ${styles.ringInner}`} />
        <LogoMark size={56} />
      </div>
      <p className={styles.name}>{SITE_NAME}</p>
      <div className={styles.track} aria-hidden="true">
        <span className={styles.fill} />
      </div>
      <p className={styles.label}>Loading…</p>
    </div>
  );
}
