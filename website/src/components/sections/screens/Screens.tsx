'use client';

import { useRef } from 'react';
import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { SCREENS } from '@/content/screens';
import styles from './Screens.module.css';

export function Screens() {
  const track = useRef<HTMLUListElement>(null);

  function scrollByPage(direction: 1 | -1) {
    const node = track.current;
    if (!node) return;
    node.scrollBy({ left: direction * node.clientWidth * 0.8, behavior: 'smooth' });
  }

  return (
    <Section id="screens" labelledBy="screens-title">
      <SectionHeading id="screens-title" eyebrow={SCREENS.eyebrow} title={SCREENS.title} />
      <div className={styles.wrap}>
        <ul
          ref={track}
          className={styles.track}
          tabIndex={0}
          aria-label="App screenshots, scroll sideways"
        >
          {SCREENS.slides.map((slide) => (
            <li key={slide.src} className={styles.slide}>
              <PhoneFrame src={slide.src} alt={slide.alt} />
              <p className={styles.caption}>{slide.caption}</p>
            </li>
          ))}
        </ul>
        <div className={styles.controls}>
          <button
            type="button"
            className={styles.arrow}
            onClick={() => scrollByPage(-1)}
            aria-label="Previous screens"
          >
            ←
          </button>
          <button
            type="button"
            className={styles.arrow}
            onClick={() => scrollByPage(1)}
            aria-label="Next screens"
          >
            →
          </button>
        </div>
      </div>
    </Section>
  );
}
