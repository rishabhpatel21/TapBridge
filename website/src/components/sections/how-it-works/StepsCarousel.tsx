'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { HOW_IT_WORKS } from '@/content/howItWorks';
import { centeredScrollLeft } from '@/lib/carousel';
import { swipeFrame } from '@/lib/steps';
import { Phone3D } from './Phone3D';
import styles from './StepsCarousel.module.css';

const { steps } = HOW_IT_WORKS;
const POSES = steps.map((step) => step.pose);
const SHEEN_DEG_PER_UNIT = Math.PI / 180;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Phone-sized layout. The 3D phone sits above a row of slides; swiping the row sideways turns
 * the phone from one step's pose to the next, the same turn the pinned story plays on scroll.
 * The slides carry the phone's space at their top, so a swipe that starts on the phone works.
 */
export function StepsCarousel() {
  const stageRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);
  const [shownScreen, setShownScreen] = useState({ step: 0, screen: 0 });

  useEffect(() => {
    const scroller = scrollerRef.current;
    const stage = stageRef.current;
    if (!scroller || !stage) return;
    let frame = 0;

    const paint = () => {
      frame = 0;
      const first = scroller.children[0] as HTMLElement | undefined;
      const second = scroller.children[1] as HTMLElement | undefined;
      if (!first || !second) return;
      const stride = second.offsetLeft - first.offsetLeft;
      if (stride <= 0) return;
      const raw = scroller.scrollLeft / stride;
      // Reduced motion: no turning, the phone just switches pose on the nearest slide.
      const position = prefersReducedMotion() ? Math.round(raw) : raw;
      const next = swipeFrame(position, POSES);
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
      if (!frame) frame = window.requestAnimationFrame(paint);
    };

    paint();
    scroller.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      scroller.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  // A swipe to another step always starts that step on its first screen.
  const sub = shownScreen.step === active ? shownScreen.screen : 0;

  const goTo = useCallback((index: number) => {
    const scroller = scrollerRef.current;
    const slide = scroller?.children[index] as HTMLElement | undefined;
    if (!scroller || !slide) return;
    scroller.scrollTo({
      left: centeredScrollLeft(slide.offsetLeft, slide.offsetWidth, scroller.clientWidth),
      behavior: prefersReducedMotion() ? 'auto' : 'smooth'
    });
  }, []);

  return (
    <div className={styles.root}>
      <div className={styles.heading}>
        <SectionHeading
          id="how-title-mobile"
          eyebrow={HOW_IT_WORKS.eyebrow}
          title={HOW_IT_WORKS.title}
        />
      </div>

      <div className={styles.deck}>
        <div className={styles.stage} ref={stageRef} aria-hidden={false}>
          <div className={styles.glow} aria-hidden="true" />
          <div className={styles.float}>
            <div className={styles.perspective}>
              <Phone3D steps={steps} active={active} sub={sub} />
            </div>
            <div className={styles.shadow} aria-hidden="true" />
          </div>
        </div>

        <ul className={styles.scroller} ref={scrollerRef} aria-label="Steps, swipe sideways">
          {steps.map((step, index) => (
            <li key={step.label} className={styles.slide} data-active={index === active}>
              <p className={styles.label}>{step.label}</p>
              <h3 className={styles.title}>{step.title}</h3>
              <p className={styles.body}>{step.body}</p>
              {step.note ? <p className={styles.note}>{step.note}</p> : null}
              {step.screens.length > 1 ? (
                <div className={styles.screens} role="group" aria-label="Screens in this step">
                  {step.screens.map((screen, screenIndex) => (
                    <button
                      key={screen.caption}
                      type="button"
                      className={styles.screenButton}
                      data-active={index === active && screenIndex === sub}
                      aria-pressed={index === active && screenIndex === sub}
                      onClick={() => setShownScreen({ step: index, screen: screenIndex })}
                    >
                      {screen.caption}
                    </button>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      <ol className={styles.dashes} aria-label="Go to step">
        {steps.map((step, index) => (
          <li key={step.label}>
            <button
              type="button"
              className={styles.dash}
              data-active={index === active}
              aria-label={`Step ${index + 1}: ${step.title}`}
              aria-current={index === active ? 'step' : undefined}
              onClick={() => goTo(index)}
            />
          </li>
        ))}
      </ol>
    </div>
  );
}
