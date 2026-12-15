'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { HOW_IT_WORKS } from '@/content/howItWorks';
import { centeredScrollLeft, nearestIndex } from '@/lib/carousel';
import styles from './StepsCarousel.module.css';

const { steps } = HOW_IT_WORKS;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Phone-sized layout: the five steps as slides you swipe through sideways. */
export function StepsCarousel() {
  const scrollerRef = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let frame = 0;

    const read = () => {
      frame = 0;
      const slides = Array.from(scroller.children) as HTMLElement[];
      const centers = slides.map((slide) => slide.offsetLeft + slide.offsetWidth / 2);
      setActive(nearestIndex(centers, scroller.scrollLeft + scroller.clientWidth / 2));
    };

    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(read);
    };

    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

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
      <ul className={styles.scroller} ref={scrollerRef} aria-label="Steps, swipe sideways">
        {steps.map((step, index) => (
          <li key={step.label} className={styles.slide} data-active={index === active}>
            <div className={styles.phone}>
              <PhoneFrame src={step.screen} alt={step.screenAlt} />
            </div>
            <p className={styles.label}>{step.label}</p>
            <h3 className={styles.title}>{step.title}</h3>
            <p className={styles.body}>{step.body}</p>
          </li>
        ))}
      </ul>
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
