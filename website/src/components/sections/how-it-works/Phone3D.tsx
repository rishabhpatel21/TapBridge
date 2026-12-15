import Image from 'next/image';
import { LogoMark } from '@/components/ui/Logo';
import { lightVariant } from '@/lib/screens';
import type { Step } from '@/content/howItWorks';
import styles from './Phone3D.module.css';

const SCREEN_WIDTH_PX = 780;
const SCREEN_HEIGHT_PX = 1688;
const SLICE_COUNT = 9;
const SIZES = '(max-width: 860px) 40vw, 320px';

interface Phone3DProps {
  steps: readonly Step[];
  active: number;
}

/** Distinct screenshots, so two steps that share a screen load it once. */
function uniqueScreens(steps: readonly Step[]): string[] {
  return [...new Set(steps.map((step) => step.screen))];
}

/** A phone built from CSS 3D layers, so it can turn all the way round. */
export function Phone3D({ steps, active }: Phone3DProps) {
  const current = steps[active];
  return (
    <div className={styles.body} data-phone-body>
      {Array.from({ length: SLICE_COUNT }, (_, slice) => (
        <span
          key={slice}
          className={styles.slice}
          style={{ '--slice': slice - (SLICE_COUNT - 1) / 2 } as React.CSSProperties}
          aria-hidden="true"
        />
      ))}

      <div className={`${styles.face} ${styles.front}`}>
        <div className={styles.screen}>
          {uniqueScreens(steps).map((src) => {
            const shown = current?.screen === src;
            return (
              <span key={src} className={styles.shot} data-shown={shown}>
                <Image
                  src={src}
                  alt={shown ? (current?.screenAlt ?? '') : ''}
                  aria-hidden={!shown}
                  width={SCREEN_WIDTH_PX}
                  height={SCREEN_HEIGHT_PX}
                  sizes={SIZES}
                  className={`${styles.image} ${styles.dark}`}
                />
                <Image
                  src={lightVariant(src)}
                  alt=""
                  aria-hidden="true"
                  width={SCREEN_WIDTH_PX}
                  height={SCREEN_HEIGHT_PX}
                  sizes={SIZES}
                  className={`${styles.image} ${styles.light}`}
                />
              </span>
            );
          })}
          <span className={styles.island} aria-hidden="true" />
          {steps.map((step, index) =>
            step.waiting ? (
              <p
                key={step.label}
                className={styles.waiting}
                data-shown={index === active}
                aria-hidden={index !== active}
              >
                <span className={styles.spinner} aria-hidden="true" />
                {step.waiting}
              </p>
            ) : null
          )}
          {steps.map((step, index) =>
            step.toast ? (
              <p
                key={step.label}
                className={styles.toast}
                data-shown={index === active}
                aria-hidden={index !== active}
              >
                <span className={styles.check} aria-hidden="true">
                  ✓
                </span>
                {step.toast}
              </p>
            ) : null
          )}
          <span className={styles.sheen} aria-hidden="true" />
        </div>
      </div>

      <div className={`${styles.face} ${styles.back}`} aria-hidden="true">
        <span className={styles.camera}>
          <i />
          <i />
          <i />
        </span>
        <span className={styles.mark}>
          <LogoMark size={56} />
        </span>
      </div>
    </div>
  );
}
