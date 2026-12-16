'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { SCREENS, type ScreenSlide } from '@/content/screens';
import styles from './Screens.module.css';

const { slides } = SCREENS;

/**
 * A bento grid of app screens. Portrait phones take a tall cell and sideways phones a wide one,
 * so every screen shows at once with no carousel to operate. Selecting a card opens a larger
 * view in a native dialog, which gives focus handling and Escape to close for free.
 */
export function Screens() {
  const [open, setOpen] = useState<ScreenSlide | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const show = useCallback((slide: ScreenSlide, trigger: HTMLElement) => {
    returnFocusRef.current = trigger;
    setOpen(slide);
  }, []);

  const close = useCallback(() => {
    setOpen(null);
    returnFocusRef.current?.focus();
  }, []);

  return (
    <Section id="screens" labelledBy="screens-title">
      <SectionHeading id="screens-title" eyebrow={SCREENS.eyebrow} title={SCREENS.title} />

      <ul className={styles.grid}>
        {slides.map((slide) => (
          <li key={slide.src} className={styles.cell} data-shape={slide.shape ?? 'portrait'}>
            <button
              type="button"
              className={styles.card}
              onClick={(event) => show(slide, event.currentTarget)}
              aria-label={`Enlarge: ${slide.caption}`}
            >
              <PhoneFrame
                src={slide.src}
                alt={slide.alt}
                shape={slide.shape}
                className={styles.phone}
              />
              <span className={styles.label}>{slide.caption}</span>
            </button>
          </li>
        ))}
      </ul>

      <dialog
        ref={dialogRef}
        className={styles.dialog}
        data-shape={open?.shape ?? 'portrait'}
        aria-label={open?.caption ?? 'Screen preview'}
        onClose={() => setOpen(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        {open ? (
          <figure className={styles.figure}>
            <PhoneFrame
              src={open.src}
              alt={open.alt}
              shape={open.shape}
              className={styles.large}
              priority
            />
            <figcaption className={styles.caption}>{open.caption}</figcaption>
          </figure>
        ) : null}
        <button type="button" className={styles.close} onClick={close} aria-label="Close preview">
          ×
        </button>
      </dialog>
    </Section>
  );
}
