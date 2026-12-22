'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { HOW_IT_WORKS, SCREEN_SEQUENCE, sequenceIndex, type Companion } from '@/content/howItWorks';
import { pinnedProgress, restProgress, smoothProgress, stepFrame } from '@/lib/steps';
import { Phone3D } from './Phone3D';
import { StepsCarousel } from './StepsCarousel';
import styles from './HowItWorks.module.css';

const { steps } = HOW_IT_WORKS;
/** The phone rests on every screen, not only every step, and turns between them. */
const POSES = SCREEN_SEQUENCE.map((entry) => entry.pose);
const SHEEN_DEG_PER_UNIT = Math.PI / 180;
/** Longest frame the smoothing will count, so a stalled tab does not jump on return. */
const MAX_FRAME_MS = 64;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Below this width the steps are a swipeable carousel, not the pinned 3D story. */
const PHONE_LAYOUT_QUERY = '(max-width: 859px)';

function isPhoneLayout(): boolean {
  return window.matchMedia(PHONE_LAYOUT_QUERY).matches;
}

function CompanionCard({ companion, shown }: { companion: Companion; shown: boolean }) {
  return (
    <div
      className={`${styles.companion} ${companion.kind === 'pc' ? styles.companionPc : styles.companionApprove}`}
      data-shown={shown}
      aria-hidden="true"
    >
      <p className={styles.companionTitle}>{companion.title}</p>
      <p className={styles.companionBody}>{companion.body}</p>
      {companion.action ? <span className={styles.companionAction}>{companion.action}</span> : null}
    </div>
  );
}

export function HowItWorks() {
  const rootRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [sub, setSub] = useState(0);

  useEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    if (!root || !stage || prefersReducedMotion()) return;
    let frame = 0;
    let lastTime = 0;
    let target = 0;
    let shown = 0;

    const readTarget = () => {
      const rect = root.getBoundingClientRect();
      return pinnedProgress(rect.top, rect.height, window.innerHeight);
    };

    const paint = (progress: number) => {
      const next = stepFrame(progress, POSES);
      const entry = SCREEN_SEQUENCE[next.index];
      if (!entry) return;
      const { pose } = next;
      stage.style.setProperty('--yaw', `${pose.yaw.toFixed(2)}deg`);
      stage.style.setProperty('--pitch', `${pose.pitch.toFixed(2)}deg`);
      stage.style.setProperty('--roll', `${pose.roll.toFixed(2)}deg`);
      stage.style.setProperty(
        '--sheen',
        Math.abs(Math.sin(pose.yaw * SHEEN_DEG_PER_UNIT)).toFixed(3)
      );
      setActive((current) => (current === entry.stepIndex ? current : entry.stepIndex));
      setSub((current) => (current === entry.screenIndex ? current : entry.screenIndex));
    };

    /** Glides the shown progress toward the scroll position, so wheel notches do not jump. */
    function tick(now: number) {
      const elapsed = Math.min(now - lastTime, MAX_FRAME_MS);
      lastTime = now;
      shown = smoothProgress(shown, target, elapsed);
      paint(shown);
      frame = shown === target ? 0 : window.requestAnimationFrame(tick);
    }

    const onScroll = () => {
      if (isPhoneLayout()) return;
      target = readTarget();
      if (frame) return;
      lastTime = performance.now();
      frame = window.requestAnimationFrame(tick);
    };

    target = readTarget();
    shown = target;
    paint(shown);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const goTo = useCallback((index: number) => {
    const root = rootRef.current;
    if (!root) return;
    const travel = root.offsetHeight - window.innerHeight;
    const top = root.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + restProgress(sequenceIndex(index, 0), POSES.length) * travel });
  }, []);

  return (
    <section
      id="how-it-works"
      ref={rootRef}
      aria-labelledby="how-title"
      className={styles.root}
      style={{ '--step-units': POSES.length } as React.CSSProperties}
    >
      <div className={styles.pin}>
        <div className={styles.text}>
          <p className={styles.eyebrow}>{HOW_IT_WORKS.eyebrow}</p>
          <h2 id="how-title" className={styles.title}>
            {HOW_IT_WORKS.title}
          </h2>
          <ol className={styles.dashes} aria-label="Steps">
            {steps.map((step, index) => (
              <li key={step.label}>
                <button
                  type="button"
                  className={styles.dash}
                  data-active={index === active}
                  aria-label={`Go to step ${index + 1}: ${step.title}`}
                  aria-current={index === active ? 'step' : undefined}
                  onClick={() => goTo(index)}
                />
              </li>
            ))}
          </ol>
          <div className={styles.copy} aria-live="polite">
            {steps.map((step, index) => (
              <div
                key={step.label}
                className={styles.copyStep}
                data-active={index === active}
                aria-hidden={index !== active}
              >
                <p className={styles.label}>{step.label}</p>
                <h3 className={styles.stepTitle}>{step.title}</h3>
                <p className={styles.stepBody}>{step.body}</p>
                {step.note ? <p className={styles.stepNote}>{step.note}</p> : null}
                {step.screens.length > 1 ? (
                  <ol className={styles.screenDots} aria-label="Screens in this step">
                    {step.screens.map((screen, screenIndex) => (
                      <li
                        key={screen.caption}
                        className={styles.screenDot}
                        data-active={index === active && screenIndex === sub}
                        data-seen={index === active && screenIndex < sub}
                      >
                        <span>{screen.caption}</span>
                      </li>
                    ))}
                  </ol>
                ) : null}
              </div>
            ))}
          </div>
        </div>

        <div className={styles.stage} ref={stageRef}>
          <div className={styles.glow} aria-hidden="true" />
          <div className={styles.float}>
            <div className={styles.perspective}>
              <Phone3D steps={steps} active={active} sub={sub} />
            </div>
            <div className={styles.shadow} aria-hidden="true" />
          </div>
          {steps.map((step, index) =>
            step.companion ? (
              <CompanionCard
                key={step.label}
                companion={step.companion}
                shown={index === active && sub >= (step.companion.appearsAtScreen ?? 0)}
              />
            ) : null
          )}
        </div>
      </div>

      <div className={styles.carousel}>
        <StepsCarousel />
      </div>

      <div className={styles.fallback}>
        <Section id="how-it-works-static" labelledBy="how-title-static">
          <SectionHeading
            id="how-title-static"
            eyebrow={HOW_IT_WORKS.eyebrow}
            title={HOW_IT_WORKS.title}
          />
          <ol className={styles.fallbackList}>
            {steps.map((step) => (
              <li key={step.label} className={styles.fallbackItem}>
                <div className={styles.fallbackPhones}>
                  {step.screens.map((screen) => (
                    <div key={screen.src} className={styles.fallbackPhone}>
                      <PhoneFrame src={screen.src} alt={screen.alt} />
                    </div>
                  ))}
                </div>
                <div>
                  <p className={styles.label}>{step.label}</p>
                  <h3 className={styles.stepTitle}>{step.title}</h3>
                  <p className={styles.stepBody}>{step.body}</p>
                  {step.note ? <p className={styles.stepNote}>{step.note}</p> : null}
                </div>
              </li>
            ))}
          </ol>
        </Section>
      </div>
    </section>
  );
}
