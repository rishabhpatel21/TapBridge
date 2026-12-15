'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent
} from 'react';
import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { SCREENS } from '@/content/screens';
import { fanPose, pointerOffset, scrollProgress, swipeStep, wrapIndex } from '@/lib/fan';
import styles from './Screens.module.css';

const { slides } = SCREENS;
const AUTOPLAY_MS = 4000;
const SWIPE_THRESHOLD_PX = 50;
const WHEEL_THRESHOLD = 30;
const WHEEL_COOLDOWN_MS = 500;
/** Fraction of the remaining distance the tilt covers each frame. */
const TILT_EASING = 0.1;
const TILT_SETTLE_EPSILON = 0.001;
const MIN_SPREAD = 0.55;
const LIFT_PX = 48;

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
    '--d': pose.distance,
    '--b': `${pose.blurPx}px`,
    zIndex: pose.zIndex
  } as CSSProperties;
}

/** Eases `--mx` / `--my` on the deck toward the pointer without re-rendering React. */
function useCursorTilt(deck: React.RefObject<HTMLDivElement | null>) {
  const target = useRef({ x: 0, y: 0 });
  const current = useRef({ x: 0, y: 0 });
  const frame = useRef(0);

  const loop = useRef<() => void>(() => undefined);

  useEffect(() => {
    loop.current = () => {
      const node = deck.current;
      if (!node) return;
      const dx = target.current.x - current.current.x;
      const dy = target.current.y - current.current.y;
      current.current.x += dx * TILT_EASING;
      current.current.y += dy * TILT_EASING;
      node.style.setProperty('--mx', current.current.x.toFixed(4));
      node.style.setProperty('--my', current.current.y.toFixed(4));
      const settled = Math.abs(dx) < TILT_SETTLE_EPSILON && Math.abs(dy) < TILT_SETTLE_EPSILON;
      frame.current = settled ? 0 : requestAnimationFrame(() => loop.current());
    };
  }, [deck]);

  const start = useCallback(() => {
    if (frame.current === 0) frame.current = requestAnimationFrame(() => loop.current());
  }, []);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const aim = useCallback(
    (clientX: number, clientY: number, rect: DOMRect) => {
      target.current = pointerOffset(clientX, clientY, rect);
      start();
    },
    [start]
  );

  const reset = useCallback(() => {
    target.current = { x: 0, y: 0 };
    start();
  }, [start]);

  return { aim, reset };
}

/**
 * Fanned stack of phones. The active phone sits flat in front and the rest fan out behind it.
 * The whole deck leans toward the cursor, opens up as the section scrolls into view, and can
 * be driven by drag or swipe, horizontal wheel, arrow keys, dots or autoplay.
 */
export function Screens() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const dragStartX = useRef<number | null>(null);
  const lastWheel = useRef(0);
  const { aim, reset } = useCursorTilt(deckRef);

  const go = useCallback(
    (step: number) => setActive((current) => wrapIndex(current + step, slides.length)),
    []
  );

  useEffect(() => {
    if (paused || prefersReducedMotion()) return;
    const timer = window.setInterval(() => go(1), AUTOPLAY_MS);
    return () => window.clearInterval(timer);
  }, [paused, active, go]);

  // Scroll-linked: the fan opens and settles as the section enters the viewport.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || prefersReducedMotion()) return;
    let queued = false;
    const update = () => {
      queued = false;
      const progress = scrollProgress(stage.getBoundingClientRect().top, window.innerHeight);
      stage.style.setProperty('--spread', (MIN_SPREAD + (1 - MIN_SPREAD) * progress).toFixed(3));
      stage.style.setProperty('--lift', `${((1 - progress) * LIFT_PX).toFixed(1)}px`);
    };
    const onScroll = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'touch' || prefersReducedMotion()) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) aim(event.clientX, event.clientY, rect);
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    dragStartX.current = event.clientX;
  }

  function onPointerUp(event: PointerEvent<HTMLDivElement>) {
    if (dragStartX.current === null) return;
    const step = swipeStep(event.clientX - dragStartX.current, SWIPE_THRESHOLD_PX);
    dragStartX.current = null;
    if (step !== 0) go(step);
  }

  function onWheel(event: React.WheelEvent<HTMLDivElement>) {
    // Only sideways trackpad scrolls move the deck, so vertical page scrolling is never hijacked.
    if (
      Math.abs(event.deltaX) < WHEEL_THRESHOLD ||
      Math.abs(event.deltaX) < Math.abs(event.deltaY)
    ) {
      return;
    }
    const now = performance.now();
    if (now - lastWheel.current < WHEEL_COOLDOWN_MS) return;
    lastWheel.current = now;
    go(event.deltaX > 0 ? 1 : -1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const keys: Record<string, () => void> = {
      ArrowRight: () => go(1),
      ArrowLeft: () => go(-1),
      Home: () => setActive(0),
      End: () => setActive(slides.length - 1)
    };
    const handler = keys[event.key];
    if (!handler) return;
    event.preventDefault();
    handler();
  }

  return (
    <Section id="screens" labelledBy="screens-title">
      <SectionHeading id="screens-title" eyebrow={SCREENS.eyebrow} title={SCREENS.title} />
      <div
        className={styles.wrap}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        onKeyDown={onKeyDown}
      >
        <div
          ref={stageRef}
          className={styles.stage}
          role="group"
          aria-roledescription="carousel"
          aria-label="App screens. Use the arrow keys, or drag, to change screen."
          tabIndex={0}
          onPointerMove={onPointerMove}
          onPointerLeave={reset}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (dragStartX.current = null)}
          onWheel={onWheel}
          onDragStart={(event) => event.preventDefault()}
        >
          <div ref={deckRef} className={styles.deck}>
            <ul className={styles.cards}>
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
          </div>
        </div>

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
