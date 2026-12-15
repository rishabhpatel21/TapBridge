'use client';

import { useInView } from '@/hooks/useInView';
import styles from './FaqLabel.module.css';

const LETTER_STAGGER_MS = 90;

/** Tall rotated label whose letters slide in once, when the section scrolls into view. */
export function FaqLabel({ text }: { text: string }) {
  const { ref, inView } = useInView<HTMLSpanElement>(0.4);

  return (
    <span ref={ref} className={`${styles.label} ${inView ? styles.in : ''}`} aria-hidden="true">
      {[...text].map((letter, index) => (
        <span
          key={index}
          className={styles.letter}
          style={{ transitionDelay: `${index * LETTER_STAGGER_MS}ms` }}
        >
          {letter}
        </span>
      ))}
    </span>
  );
}
