import Image from 'next/image';
import { lightVariant } from '@/lib/screens';
import styles from './PhoneFrame.module.css';

interface PhoneFrameProps {
  /** Dark-theme screenshot. The light one is `<name>-light.webp` next to it. */
  src: string;
  alt: string;
  priority?: boolean;
  className?: string;
}

const SCREEN_WIDTH_PX = 780;
const SCREEN_HEIGHT_PX = 1688;
const SIZES = '(max-width: 600px) 60vw, 280px';

/** Phone bezel around a 390x844 app screenshot that follows the site theme. */
export function PhoneFrame({ src, alt, priority = false, className }: PhoneFrameProps) {
  return (
    <div className={[styles.frame, className].filter(Boolean).join(' ')}>
      <Image
        src={src}
        alt={alt}
        width={SCREEN_WIDTH_PX}
        height={SCREEN_HEIGHT_PX}
        priority={priority}
        sizes={SIZES}
        className={`${styles.screen} ${styles.dark}`}
      />
      <Image
        src={lightVariant(src)}
        alt=""
        aria-hidden="true"
        width={SCREEN_WIDTH_PX}
        height={SCREEN_HEIGHT_PX}
        priority={priority}
        sizes={SIZES}
        className={`${styles.screen} ${styles.light}`}
      />
    </div>
  );
}
