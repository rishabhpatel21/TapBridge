'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  DRAG_SIZE_PX,
  RING_SIZE_PX,
  circleAt,
  frameAround,
  geometryDistance,
  lerpGeometry,
  parseRadiusPx,
  resolveCursorTarget,
  type CursorTarget,
  type RingGeometry
} from '@/lib/cursor';
import styles from './CustomCursor.module.css';

const RING_EASING = 0.2;
const GLOW_EASING = 0.08;
const REFERENCE_FRAME_MS = 1000 / 60;
const MAX_FRAME_MS = 64;
/** After a click or a finished transition the page may have shifted under a still pointer. */
const WATCH_AFTER_LAYOUT_MS = 700;
/** Leaving one framed element and entering another within this long counts as one hop. */
const FRAME_HOP_MS = 250;
/** Easing used while framing: quick, so the frame is on its element almost at once. */
const FRAME_EASING = 0.5;
const GLOW_SIZE_PX = 560;
const SETTLE_EPSILON_PX = 0.3;
const CHIP_OFFSET_PX = 16;
const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** The custom cursor is only for fine pointers, and never for reduced-motion users. */
function subscribe(onChange: () => void): () => void {
  const queries = [window.matchMedia(FINE_POINTER_QUERY), window.matchMedia(REDUCED_MOTION_QUERY)];
  queries.forEach((query) => query.addEventListener('change', onChange));
  return () => queries.forEach((query) => query.removeEventListener('change', onChange));
}

function isEnabled(): boolean {
  return (
    window.matchMedia(FINE_POINTER_QUERY).matches &&
    !window.matchMedia(REDUCED_MOTION_QUERY).matches
  );
}

type Visual = 'default' | 'frame' | 'drag';

/**
 * Custom cursor: a precise dot, a trailing ring that morphs into a frame around whatever is
 * clickable or marked `data-cursor="frame"`, a "Drag" bubble over `data-cursor="drag"` areas,
 * and a soft spotlight that also lights up the border of `[data-spotlight]` cards.
 */
export function CustomCursor() {
  const enabled = useSyncExternalStore(subscribe, isEnabled, () => false);

  const dotRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const chipRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!enabled) return;
    const root = document.documentElement;
    root.dataset.cursor = 'custom';

    const pointer = { x: -100, y: -100, seen: false };
    const glow = { x: -1000, y: -1000 };
    let ring: RingGeometry = circleAt(pointer.x, pointer.y, RING_SIZE_PX);
    let target: CursorTarget = { mode: 'default' };
    let frameElement: Element | null = null;
    let underPointer: Element | null = null;
    let watchUntil = 0;
    let lastFramedAt = 0;
    let frame = 0;
    let lastTime = 0;

    /** Easing that takes the same wall-clock time at 60fps and at 20fps. */
    const easeFactor = (base: number, elapsedMs: number) =>
      1 - Math.pow(1 - base, elapsedMs / REFERENCE_FRAME_MS);

    const setVisual = (visual: Visual, label: string | null, chip: string | null) => {
      const ringNode = ringRef.current;
      if (!ringNode) return;
      ringNode.dataset.visual = visual;
      if (labelRef.current) labelRef.current.textContent = visual === 'drag' ? label : '';
      if (chipRef.current) {
        chipRef.current.textContent = chip ?? '';
        chipRef.current.dataset.on = chip ? 'true' : 'false';
      }
      if (dotRef.current) dotRef.current.dataset.hidden = String(visual === 'drag');
    };

    const wantedGeometry = (): RingGeometry => {
      if (target.mode === 'drag') return circleAt(pointer.x, pointer.y, DRAG_SIZE_PX);
      if (target.mode === 'frame' && frameElement?.isConnected) {
        const rect = frameElement.getBoundingClientRect();
        const radius = parseRadiusPx(getComputedStyle(frameElement).borderTopLeftRadius);
        return frameAround(rect, radius);
      }
      return circleAt(pointer.x, pointer.y, RING_SIZE_PX);
    };

    const paintRing = () => {
      const node = ringRef.current;
      if (!node) return;
      node.style.transform = `translate3d(${ring.x}px, ${ring.y}px, 0) scale(var(--press))`;
      node.style.width = `${ring.width}px`;
      node.style.height = `${ring.height}px`;
      node.style.borderRadius = `${ring.radius}px`;
    };

    const readCards = () => {
      const vh = window.innerHeight;
      const lit: Array<{ card: HTMLElement; left: number; top: number }> = [];
      document.querySelectorAll<HTMLElement>('[data-spotlight]').forEach((card) => {
        const rect = card.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > vh) return;
        lit.push({ card, left: rect.left, top: rect.top });
      });
      return lit;
    };

    const tick = (now: number) => {
      const elapsed = Math.min(now - (lastTime || now - REFERENCE_FRAME_MS), MAX_FRAME_MS);
      lastTime = now;

      // The page can move under a still pointer (an accordion closing, a scroll finishing), and
      // the browser sends no pointer event for that. Look again every frame while it matters.
      if (target.mode === 'frame') lastFramedAt = performance.now();
      if (pointer.seen && (target.mode !== 'default' || now < watchUntil)) {
        const under = document.elementFromPoint(pointer.x, pointer.y);
        if (under !== underPointer) retarget(under);
      }

      // Read layout first, then write, so each frame does one layout pass at most.
      const wanted = wantedGeometry();
      const lit = readCards();

      const base = target.mode === 'frame' ? FRAME_EASING : RING_EASING;
      ring = lerpGeometry(ring, wanted, easeFactor(base, elapsed));
      paintRing();

      const glowFactor = easeFactor(GLOW_EASING, elapsed);
      glow.x += (pointer.x - glow.x) * glowFactor;
      glow.y += (pointer.y - glow.y) * glowFactor;
      if (glowRef.current) {
        glowRef.current.style.transform = `translate3d(${glow.x - GLOW_SIZE_PX / 2}px, ${glow.y - GLOW_SIZE_PX / 2}px, 0)`;
      }
      lit.forEach(({ card, left, top }) => {
        card.style.setProperty('--sx', `${(pointer.x - left).toFixed(1)}px`);
        card.style.setProperty('--sy', `${(pointer.y - top).toFixed(1)}px`);
      });

      const settled =
        geometryDistance(ring, wanted) < SETTLE_EPSILON_PX &&
        Math.abs(glow.x - pointer.x) < 1 &&
        Math.abs(glow.y - pointer.y) < 1;
      if (settled && target.mode === 'default' && now >= watchUntil) {
        frame = 0;
        lastTime = 0;
        return;
      }
      frame = requestAnimationFrame(tick);
    };

    const kick = () => {
      if (frame === 0) frame = requestAnimationFrame(tick);
    };

    const retarget = (element: Element | null) => {
      const now = performance.now();
      const wasFraming = target.mode === 'frame' || now - lastFramedAt < FRAME_HOP_MS;
      underPointer = element;
      target = resolveCursorTarget(element);
      frameElement = target.mode === 'frame' ? target.element : null;
      if (target.mode === 'drag') setVisual('drag', target.label, null);
      else if (target.mode === 'frame') setVisual('frame', null, target.label);
      else setVisual('default', null, null);

      // Hopping from one framed element to the next: jump straight to the new one instead of
      // sliding over from the old one, so the frame is never left on the previous link.
      if (target.mode === 'frame') lastFramedAt = now;
      if (wasFraming && target.mode === 'frame') {
        ring = wantedGeometry();
        paintRing();
      }
    };

    const show = (visible: boolean) => {
      root.dataset.cursorVisible = String(visible);
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (!pointer.seen) {
        pointer.seen = true;
        ring = circleAt(pointer.x, pointer.y, RING_SIZE_PX);
        glow.x = pointer.x;
        glow.y = pointer.y;
        show(true);
      }
      if (dotRef.current) {
        dotRef.current.style.transform = `translate3d(${pointer.x}px, ${pointer.y}px, 0)`;
      }
      if (chipRef.current) {
        chipRef.current.style.transform = `translate3d(${pointer.x + CHIP_OFFSET_PX}px, ${pointer.y + CHIP_OFFSET_PX}px, 0)`;
      }
      retarget(event.target instanceof Element ? event.target : null);
      kick();
    };

    const watchLayout = () => {
      if (!pointer.seen) return;
      watchUntil = performance.now() + WATCH_AFTER_LAYOUT_MS;
      kick();
    };

    const onScrollOrResize = () => {
      if (!pointer.seen) return;
      retarget(document.elementFromPoint(pointer.x, pointer.y));
      kick();
    };

    const press = (down: boolean) => {
      const node = ringRef.current;
      if (!node) return;
      node.dataset.pressed = String(down);
      if (!down) {
        node.classList.remove(styles.pulse!);
        void node.offsetWidth; // restart the ripple animation
        node.classList.add(styles.pulse!);
      }
    };
    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' && event.target instanceof Element) {
        retarget(event.target);
        kick();
      }
      press(true);
    };
    const onUp = () => {
      press(false);
      watchLayout();
    };
    const onLeave = (event: MouseEvent) => {
      if (event.relatedTarget === null) show(false);
    };
    const onEnter = () => {
      if (pointer.seen) show(true);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize);
    document.addEventListener('mouseout', onLeave);
    document.addEventListener('mouseover', onEnter);
    document.addEventListener('transitionend', watchLayout);
    document.addEventListener('keyup', watchLayout);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
      document.removeEventListener('mouseout', onLeave);
      document.removeEventListener('mouseover', onEnter);
      document.removeEventListener('transitionend', watchLayout);
      document.removeEventListener('keyup', watchLayout);
      delete root.dataset.cursor;
      delete root.dataset.cursorVisible;
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div className={styles.layer} aria-hidden="true">
      <div ref={glowRef} className={styles.glow} />
      <div ref={ringRef} className={styles.ring} data-visual="default">
        <span ref={labelRef} className={styles.label} />
      </div>
      <div ref={chipRef} className={styles.chip} data-on="false" />
      <div ref={dotRef} className={styles.dot} />
    </div>
  );
}
