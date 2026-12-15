import type { ReactNode } from 'react';
import styles from './Section.module.css';

interface SectionProps {
  id: string;
  labelledBy: string;
  children: ReactNode;
}

export function Section({ id, labelledBy, children }: SectionProps) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={styles.section}>
      <div className={styles.inner}>{children}</div>
    </section>
  );
}
