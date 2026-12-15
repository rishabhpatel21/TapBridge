'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { HOW_IT_WORKS, type Companion } from '@/content/howItWorks';
import { pinnedProgress, restProgress, stepFrame } from '@/lib/steps';
import { Phone3D } from './Phone3D';
import styles from './HowItWorks.module.css';

const { steps } = HOW_IT_WORKS;
const POSES = steps.map((step) => step.pose);
const SHEEN_DEG_PER_UNIT = Math.PI / 180;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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

  useEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    if (!root || !stage || prefersReducedMotion()) return;
    let frame = 0;

    const update = () => {
      frame = 0;
      const rect = root.getBoundingClientRect();
      const progress = pinnedProgress(rect.top, rect.height, window.innerHeight);
      const next = stepFrame(progress, POSES);
      const { pose } = next;
      stage.style.setProperty('--yaw', `${pose.yaw.toFixed(2)}deg`);
      stage.style.setProperty('--pitch', `${pose.pitch.toFixed(2)}deg`);
      stage.style.setProperty('--roll', `${pose.roll.toFixed(2)}deg`);
      stage.style.setProperty(
        '--sheen',
        Math.abs(Math.sin(pose.yaw * SHEEN_DEG_PER_UNIT)).toFixed(3)
      );
      setActive((current) => (current === next.index ? current : next.index));
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const goTo = useCallback((index: number) => {
    const root = rootRef.current;
    if (!root) return;
    const travel = root.offsetHeight - window.innerHeight;
    const top = root.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + restProgress(index, steps.length) * travel });
  }, []);

  return (
    <section
      id="how-it-works"
      ref={rootRef}
      aria-labelledby="how-title"
      className={styles.root}
      style={{ '--step-count': steps.length } as React.CSSProperties}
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
              </div>
            ))}
          </div>
        </div>

        <div className={styles.stage} ref={stageRef}>
          <div className={styles.glow} aria-hidden="true" />
          <div className={styles.perspective}>
            <Phone3D steps={steps} active={active} />
          </div>
          <div className={styles.shadow} aria-hidden="true" />
          {steps.map((step, index) =>
            step.companion ? (
              <CompanionCard key={step.label} companion={step.companion} shown={index === active} />
            ) : null
          )}
        </div>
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
                <div className={styles.fallbackPhone}>
                  <PhoneFrame src={step.screen} alt={step.screenAlt} />
                </div>
                <div>
                  <p className={styles.label}>{step.label}</p>
                  <h3 className={styles.stepTitle}>{step.title}</h3>
                  <p className={styles.stepBody}>{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      </div>
    </section>
  );
}
