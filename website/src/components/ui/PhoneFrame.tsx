import Image from 'next/image';
import styles from './PhoneFrame.module.css';

interface PhoneFrameProps {
  src: string;
  alt: string;
  priority?: boolean;
  className?: string;
}

/** Phone bezel around a 390x844 app screenshot. */
export function PhoneFrame({ src, alt, priority = false, className }: PhoneFrameProps) {
  return (
    <div className={[styles.frame, className].filter(Boolean).join(' ')}>
      <Image
        src={src}
        alt={alt}
        width={780}
        height={1688}
        priority={priority}
        sizes="(max-width: 600px) 60vw, 280px"
        className={styles.screen}
      />
    </div>
  );
}
