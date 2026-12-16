'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent
} from 'react';
import { PhoneFrame } from '@/components/ui/PhoneFrame';
import { Section } from '@/components/ui/Section';
import { SectionHeading } from '@/components/ui/SectionHeading';
import { SCREENS } from '@/content/screens';
import {
  easeToward,
  fanPose,
  pointerOffset,
  ringOffset,
  scrollProgress,
  wrapIndex
} from '@/lib/fan';
import styles from './Screens.module.css';

const { slides } = SCREENS;
const COUNT = slides.length;
const AUTOPLAY_MS = 4000;
/** Pixels of drag that move the deck by one card. */
const DRAG_PX_PER_CARD = 150;
const DRAG_START_PX = 6;
/** Wheel delta that moves the deck by one card. */
const WHEEL_PX_PER_CARD = 260;
const WHEEL_SETTLE_MS = 160;
const DECK_EASING = 0.14;
const TILT_EASING = 0.1;
const TILT_SETTLE_EPSILON = 0.001;
const MIN_SPREAD = 0.55;
const LIFT_PX = 48;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function poseVars(index: number, position: number): Record<string, string> {
  const pose = fanPose(index, position, COUNT);
  return {
    '--x': String(pose.x),
    '--r': `${pose.rotateDeg}deg`,
    '--s': String(pose.scale),
    '--o': String(pose.opacity),
    '--d': String(pose.distance),
    '--b': `${pose.blurPx}px`,
    zIndex: String(pose.zIndex)
  };
}

function applyPose(node: HTMLElement, index: number, position: number) {
  for (const [name, value] of Object.entries(poseVars(index, position))) {
    if (name === 'zIndex') node.style.zIndex = value;
    else node.style.setProperty(name, value);
  }
}

/**
 * Fanned stack of phones. `position` is a continuous, unbounded deck position that eases toward
 * `target`, so drag, trackpad scrolling, keys and autoplay all move it smoothly. Poses are written
 * straight to the cards each frame; React only re-renders when the active card changes.
 */
export function Screens() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLLIElement | null)[]>([]);

  const position = useRef(0);
  const target = useRef(0);
  const frame = useRef(0);
  const drag = useRef<{ startX: number; startTarget: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const wheelTimer = useRef(0);
  const tilt = useRef({ x: 0, y: 0, tx: 0, ty: 0, frame: 0 });

  // Initial poses are static, so React never overwrites the values written during animation.
  const initialStyles = useMemo(
    () =>
      slides.map(
        (_, index) =>
          ({ ...poseVars(index, 0), zIndex: Number(poseVars(index, 0).zIndex) }) as CSSProperties
      ),
    []
  );

  const render = useCallback(() => {
    cardRefs.current.forEach((node, index) => {
      if (node) applyPose(node, index, position.current);
    });
  }, []);

  const loop = useRef<() => void>(() => undefined);

  useEffect(() => {
    loop.current = () => {
      position.current = easeToward(position.current, target.current, DECK_EASING);
      render();
      frame.current =
        position.current === target.current ? 0 : requestAnimationFrame(() => loop.current());
    };
  }, [render]);

  const kick = useCallback(() => {
    if (prefersReducedMotion()) {
      position.current = target.current;
      render();
      return;
    }
    if (frame.current === 0) frame.current = requestAnimationFrame(() => loop.current());
  }, [render]);

  const moveTarget = useCallback(
    (next: number) => {
      target.current = next;
      setActive(wrapIndex(Math.round(next), COUNT));
      kick();
    },
    [kick]
  );

  const go = useCallback(
    (step: number) => moveTarget(Math.round(target.current) + step),
    [moveTarget]
  );

  const goTo = useCallback(
    (index: number) => {
      const current = wrapIndex(Math.round(target.current), COUNT);
      moveTarget(Math.round(target.current) + ringOffset(index, current, COUNT));
    },
    [moveTarget]
  );

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useEffect(() => {
    if (paused || prefersReducedMotion()) return;
    const timer = window.setInterval(() => go(1), AUTOPLAY_MS);
    return () => window.clearInterval(timer);
  }, [paused, active, go]);

  // Sideways wheel / trackpad scrolling drives the deck continuously. This needs a non-passive
  // listener so the browser's own horizontal scroll or history swipe does not also fire.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return; // vertical scroll stays native
      event.preventDefault();
      moveTarget(target.current + event.deltaX / WHEEL_PX_PER_CARD);
      window.clearTimeout(wheelTimer.current);
      wheelTimer.current = window.setTimeout(
        () => moveTarget(Math.round(target.current)),
        WHEEL_SETTLE_MS
      );
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      stage.removeEventListener('wheel', onWheel);
      window.clearTimeout(wheelTimer.current);
    };
  }, [moveTarget]);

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

  // Cursor follow: the deck leans toward the pointer, eased each frame.
  const stepTilt = useRef<() => void>(() => undefined);

  useEffect(() => {
    stepTilt.current = () => {
      const state = tilt.current;
      const deck = deckRef.current;
      if (!deck) return;
      const dx = state.tx - state.x;
      const dy = state.ty - state.y;
      state.x += dx * TILT_EASING;
      state.y += dy * TILT_EASING;
      deck.style.setProperty('--mx', state.x.toFixed(4));
      deck.style.setProperty('--my', state.y.toFixed(4));
      const settled = Math.abs(dx) < TILT_SETTLE_EPSILON && Math.abs(dy) < TILT_SETTLE_EPSILON;
      state.frame = settled ? 0 : requestAnimationFrame(() => stepTilt.current());
    };
  }, []);

  const aimTilt = useCallback((x: number, y: number) => {
    tilt.current.tx = x;
    tilt.current.ty = y;
    if (tilt.current.frame === 0) {
      tilt.current.frame = requestAnimationFrame(() => stepTilt.current());
    }
  }, []);

  useEffect(() => {
    const state = tilt.current;
    return () => cancelAnimationFrame(state.frame);
  }, []);

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    drag.current = { startX: event.clientX, startTarget: target.current, moved: false };
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const state = drag.current;
    if (state) {
      const dx = event.clientX - state.startX;
      if (!state.moved && Math.abs(dx) > DRAG_START_PX) {
        state.moved = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      if (state.moved) moveTarget(state.startTarget - dx / DRAG_PX_PER_CARD);
    }
    if (event.pointerType === 'touch' || prefersReducedMotion()) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const offset = pointerOffset(event.clientX, event.clientY, rect);
    aimTilt(offset.x, offset.y);
  }

  function endDrag() {
    const state = drag.current;
    drag.current = null;
    if (!state?.moved) return;
    suppressClick.current = true;
    window.setTimeout(() => (suppressClick.current = false), 0);
    moveTarget(Math.round(target.current));
  }

  /**
   * In a 3D-transformed stack the browser's hit test can miss a receding phone, so a plain click
   * is also resolved by geometry: the front-most card whose projected box holds the pointer.
   */
  function onStageClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target instanceof Element && event.target.closest('button')) return;
    const { clientX, clientY } = event;
    let hit = -1;
    let hitZ = -Infinity;
    cardRefs.current.forEach((node, index) => {
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const inside =
        clientX >= rect.left &&
        clientX <= rect.right &&
        clientY >= rect.top &&
        clientY <= rect.bottom;
      const z = Number(node.style.zIndex);
      if (inside && z > hitZ) {
        hit = index;
        hitZ = z;
      }
    });
    if (hit >= 0 && hit !== active) goTo(hit);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const actions: Record<string, () => void> = {
      ArrowRight: () => go(1),
      ArrowLeft: () => go(-1),
      Home: () => goTo(0),
      End: () => goTo(COUNT - 1)
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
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
          data-cursor="drag"
          data-cursor-label="Drag"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={() => aimTilt(0, 0)}
          onDragStart={(event) => event.preventDefault()}
          onClick={onStageClick}
          onClickCapture={(event) => {
            if (!suppressClick.current) return;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <div ref={deckRef} className={styles.deck}>
            <ul className={styles.cards}>
              {slides.map((slide, index) => {
                const isActive = index === active;
                return (
                  <li
                    key={slide.src}
                    ref={(node) => {
                      cardRefs.current[index] = node;
                    }}
                    className={styles.card}
                    data-shape={slide.shape ?? 'portrait'}
                    style={initialStyles[index]}
                  >
                    {isActive ? (
                      <PhoneFrame src={slide.src} alt={slide.alt} shape={slide.shape} />
                    ) : (
                      <button
                        type="button"
                        className={styles.pick}
                        onClick={() => goTo(index)}
                        aria-label={`Show ${slide.caption}`}
                      >
                        <PhoneFrame src={slide.src} alt="" shape={slide.shape} />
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
                onClick={() => goTo(index)}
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
