import Image from 'next/image';
import type { ScreenShape } from '@/content/screens';
import { lightVariant } from '@/lib/screens';
import styles from './PhoneFrame.module.css';

interface PhoneFrameProps {
  /** Dark-theme screenshot. The light one is `<name>-light.webp` next to it. */
  src: string;
  alt: string;
  priority?: boolean;
  className?: string;
  /** Portrait phone by default; a sideways phone or the desktop app for wide slides. */
  shape?: ScreenShape;
}

const IMAGE_SIZE_PX: Record<ScreenShape, { width: number; height: number }> = {
  portrait: { width: 780, height: 1688 },
  landscape: { width: 1688, height: 780 },
  desktop: { width: 1380, height: 1330 }
};
const SIZES: Record<ScreenShape, string> = {
  portrait: '(max-width: 600px) 60vw, 280px',
  landscape: '(max-width: 600px) 100vw, 600px',
  desktop: '(max-width: 600px) 100vw, 680px'
};

/** Phone bezel around a 390x844 app screenshot that follows the site theme. */
export function PhoneFrame({
  src,
  alt,
  priority = false,
  className,
  shape = 'portrait'
}: PhoneFrameProps) {
  const { width, height } = IMAGE_SIZE_PX[shape];
  return (
    <div className={[styles.frame, styles[shape], className].filter(Boolean).join(' ')}>
      <Image
        src={src}
        alt={alt}
        width={width}
        height={height}
        priority={priority}
        sizes={SIZES[shape]}
        className={`${styles.screen} ${styles.dark}`}
      />
      <Image
        src={lightVariant(src)}
        alt=""
        aria-hidden="true"
        width={width}
        height={height}
        priority={priority}
        sizes={SIZES[shape]}
        className={`${styles.screen} ${styles.light}`}
      />
    </div>
  );
}
