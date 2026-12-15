import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from './Button.module.css';

type Variant = 'primary' | 'secondary' | 'ink';
type Size = 'md' | 'lg';

interface ButtonProps {
  href: string;
  children: ReactNode;
  variant?: Variant;
  size?: Size;
  /** Shown as a small tag after the label, e.g. "Soon". */
  tag?: string;
  className?: string;
}

const EXTERNAL = /^(https?:|mailto:)/;

export function Button({
  href,
  children,
  variant = 'primary',
  size = 'md',
  tag,
  className
}: ButtonProps) {
  const classes = [styles.button, styles[variant], styles[size], className]
    .filter(Boolean)
    .join(' ');
  const content = (
    <>
      <span>{children}</span>
      {tag ? <span className={styles.tag}>{tag}</span> : null}
    </>
  );

  if (EXTERNAL.test(href)) {
    return (
      <a href={href} className={classes} rel="noopener noreferrer" data-cursor-label="Tap">
        {content}
      </a>
    );
  }
  return (
    <Link href={href} className={classes} data-cursor-label="Tap">
      {content}
    </Link>
  );
}
