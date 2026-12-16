import Image from 'next/image';
import { LogoMark } from '@/components/ui/Logo';
import { lightVariant } from '@/lib/screens';
import type { Step, StepScreen } from '@/content/howItWorks';
import { screensBefore } from '@/lib/steps';
import styles from './Phone3D.module.css';

const SCREEN_WIDTH_PX = 780;
const SCREEN_HEIGHT_PX = 1688;
const SLICE_COUNT = 9;
const SIZES = '(max-width: 860px) 40vw, 320px';

interface Phone3DProps {
  steps: readonly Step[];
  active: number;
  /** Which of the active step's screens is on top. */
  sub: number;
}

interface ScreenLayer {
  key: string;
  screen: StepScreen;
  /** Position in the whole stack of screens, in step order. */
  position: number;
}

/** Every screen of every step as one stack. A later screen sits above, and covers, an earlier one. */
function screenLayers(steps: readonly Step[]): ScreenLayer[] {
  const layers: ScreenLayer[] = [];
  steps.forEach((step, stepIndex) => {
    step.screens.forEach((screen, screenIndex) => {
      layers.push({ key: `${stepIndex}-${screenIndex}`, screen, position: layers.length });
    });
  });
  return layers;
}

/** A phone built from CSS 3D layers, so it can turn all the way round. */
export function Phone3D({ steps, active, sub }: Phone3DProps) {
  const layers = screenLayers(steps);
  const counts = steps.map((step) => step.screens.length);
  const top = screensBefore(active, counts) + sub;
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
          {layers.map(({ key, screen, position }) => {
            const shown = position === top;
            return (
              <span key={key} className={styles.shot} data-covering={position <= top}>
                <Image
                  src={screen.src}
                  alt={shown ? screen.alt : ''}
                  aria-hidden={!shown}
                  width={SCREEN_WIDTH_PX}
                  height={SCREEN_HEIGHT_PX}
                  sizes={SIZES}
                  className={`${styles.image} ${styles.dark}`}
                />
                <Image
                  src={lightVariant(screen.src)}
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
