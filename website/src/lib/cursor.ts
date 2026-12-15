/** Elements the custom cursor treats as clickable. */
export const INTERACTIVE_SELECTOR = 'a[href], button:not(:disabled), summary, [role="tab"]';

export type CursorTarget =
  | { mode: 'default' }
  | { mode: 'frame'; element: Element; label: string | null }
  | { mode: 'drag'; label: string };

/** The slice of Element that target resolution needs, so it can be tested without a DOM. */
export interface CursorSource {
  closest(selector: string): CursorSource | null;
  getAttribute(name: string): string | null;
}

const DEFAULT_DRAG_LABEL = 'Drag';

/**
 * Decides what the cursor ring should do over `start`.
 * `data-cursor="drag"` and `data-cursor="frame"` win over inference; otherwise anything
 * clickable is framed. `data-cursor-label` adds a small chip next to the cursor.
 */
export function resolveCursorTarget(start: CursorSource | null): CursorTarget {
  if (!start) return { mode: 'default' };

  const explicit = start.closest('[data-cursor]');
  if (explicit) {
    const kind = explicit.getAttribute('data-cursor');
    const label = explicit.getAttribute('data-cursor-label');
    if (kind === 'drag') return { mode: 'drag', label: label ?? DEFAULT_DRAG_LABEL };
    if (kind === 'frame') return { mode: 'frame', element: explicit as unknown as Element, label };
  }

  const interactive = start.closest(INTERACTIVE_SELECTOR);
  if (interactive) {
    return {
      mode: 'frame',
      element: interactive as unknown as Element,
      label: interactive.getAttribute('data-cursor-label')
    };
  }
  return { mode: 'default' };
}

export interface RingGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

export const RING_SIZE_PX = 34;
export const DRAG_SIZE_PX = 84;
export const FRAME_PADDING_PX = 6;

/** A circle of `size` centred on the pointer. */
export function circleAt(pointerX: number, pointerY: number, size: number): RingGeometry {
  return {
    x: pointerX - size / 2,
    y: pointerY - size / 2,
    width: size,
    height: size,
    radius: size / 2
  };
}

/** A frame hugging `rect`, grown by `padding`, with its corner radius grown to match. */
export function frameAround(
  rect: { left: number; top: number; width: number; height: number },
  elementRadiusPx: number,
  padding = FRAME_PADDING_PX
): RingGeometry {
  const width = rect.width + padding * 2;
  const height = rect.height + padding * 2;
  return {
    x: rect.left - padding,
    y: rect.top - padding,
    width,
    height,
    radius: Math.min(elementRadiusPx + padding, Math.min(width, height) / 2)
  };
}

export function lerpGeometry(from: RingGeometry, to: RingGeometry, factor: number): RingGeometry {
  const mix = (a: number, b: number) => a + (b - a) * factor;
  return {
    x: mix(from.x, to.x),
    y: mix(from.y, to.y),
    width: mix(from.width, to.width),
    height: mix(from.height, to.height),
    radius: mix(from.radius, to.radius)
  };
}

export function geometryDistance(a: RingGeometry, b: RingGeometry): number {
  return Math.max(
    Math.abs(a.x - b.x),
    Math.abs(a.y - b.y),
    Math.abs(a.width - b.width),
    Math.abs(a.height - b.height),
    Math.abs(a.radius - b.radius)
  );
}

/** Parses a computed border radius such as "16px" or "0px 8px"; unknown values become 0. */
export function parseRadiusPx(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
