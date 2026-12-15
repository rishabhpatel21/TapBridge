'use client';

import { useEffect, useState } from 'react';
import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { Reveal } from '@/components/ui/Reveal';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { HOW_IT_WORKS } from '@/content/howItWorks';
import styles from './HowItWorks.module.css';

const { steps } = HOW_IT_WORKS;
const AUTO_ADVANCE_MS = 4500;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function HowItWorks() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || prefersReducedMotion()) return;
    const timer = window.setInterval(
      () => setActive((current) => (current + 1) % steps.length),
      AUTO_ADVANCE_MS
    );
    return () => window.clearInterval(timer);
  }, [paused, active]);

  const step = steps[active] ?? steps[0]!;

  return (
    <Section id="how-it-works" labelledBy="how-title">
      <SectionHeading id="how-title" eyebrow={HOW_IT_WORKS.eyebrow} title={HOW_IT_WORKS.title} />
      <div className={styles.layout}>
        <ol
          className={styles.steps}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          {steps.map((item, index) => (
            <Reveal as="li" key={item.title} delay={index * 90}>
              <button
                type="button"
                className={`${styles.step} ${index === active ? styles.stepActive : ''}`}
                aria-current={index === active ? 'step' : undefined}
                onClick={() => setActive(index)}
                onFocus={() => setPaused(true)}
                onBlur={() => setPaused(false)}
              >
                <span className={styles.number}>{index + 1}</span>
                <span className={styles.text}>
                  <span className={styles.stepTitle}>{item.title}</span>
                  <span className={styles.stepBody}>{item.body}</span>
                </span>
              </button>
            </Reveal>
          ))}
        </ol>

        <div className={styles.stage}>
          <div className={styles.phone}>
            <PhoneFrame
              key={step.screen}
              src={step.screen}
              alt={step.screenAlt}
              className={styles.screen}
            />
          </div>
          {step.toast ? (
            <p className={styles.toast} role="status">
              <span className={styles.check} aria-hidden="true">
                ✓
              </span>
              {step.toast}
            </p>
          ) : null}
        </div>
      </div>
    </Section>
  );
}
