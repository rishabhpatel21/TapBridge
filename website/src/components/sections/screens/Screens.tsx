'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { SCREENS } from '@/content/screens';
import { fanPose, wrapIndex } from '@/lib/fan';
import styles from './Screens.module.css';

const { slides } = SCREENS;
const AUTOPLAY_MS = 4000;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function poseStyle(index: number, active: number): CSSProperties {
  const pose = fanPose(index, active, slides.length);
  return {
    '--x': pose.x,
    '--r': `${pose.rotateDeg}deg`,
    '--s': pose.scale,
    '--o': pose.opacity,
    zIndex: pose.zIndex
  } as CSSProperties;
}

/** Fanned stack of phones: the active one sits flat in front, the rest fan out behind it. */
export function Screens() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || prefersReducedMotion()) return;
    const timer = window.setInterval(
      () => setActive((current) => wrapIndex(current + 1, slides.length)),
      AUTOPLAY_MS
    );
    return () => window.clearInterval(timer);
  }, [paused, active]);

  const go = (step: number) => setActive((current) => wrapIndex(current + step, slides.length));

  return (
    <Section id="screens" labelledBy="screens-title">
      <SectionHeading id="screens-title" eyebrow={SCREENS.eyebrow} title={SCREENS.title} />
      <div
        className={styles.wrap}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
      >
        <ul className={styles.stage}>
          {slides.map((slide, index) => {
            const isActive = index === active;
            return (
              <li key={slide.src} className={styles.card} style={poseStyle(index, active)}>
                {isActive ? (
                  <PhoneFrame src={slide.src} alt={slide.alt} />
                ) : (
                  <button
                    type="button"
                    className={styles.pick}
                    onClick={() => setActive(index)}
                    aria-label={`Show ${slide.caption}`}
                  >
                    <PhoneFrame src={slide.src} alt="" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>

        <p className={styles.caption} aria-live="polite">
          {slides[active]?.caption}
        </p>

        <div className={styles.controls}>
          <button
            type="button"
            className={styles.arrow}
            onClick={() => go(-1)}
            aria-label="Previous screen"
          >
            ←
          </button>
          <div className={styles.dots}>
            {slides.map((slide, index) => (
              <button
                key={slide.src}
                type="button"
                className={`${styles.dot} ${index === active ? styles.dotActive : ''}`}
                aria-label={`Go to ${slide.caption}`}
                aria-current={index === active}
                onClick={() => setActive(index)}
              />
            ))}
          </div>
          <button
            type="button"
            className={styles.arrow}
            onClick={() => go(1)}
            aria-label="Next screen"
          >
            →
          </button>
        </div>
      </div>
    </Section>
  );
}
