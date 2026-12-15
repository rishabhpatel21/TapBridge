import { KEYBOARD_HEIGHT, KEYBOARD_UNITS, keyboardLayout } from '@/lib/scene';

const KEY_GAP = 0.14;
const KEY_RADIUS = 0.16;
const KEYS = keyboardLayout();

/** The laptop's keyboard, drawn once as SVG so it stays sharp at any size. */
export function Keyboard({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox={`0 0 ${KEYBOARD_UNITS} ${KEYBOARD_HEIGHT}`}
      aria-hidden="true"
      focusable="false"
    >
      {KEYS.map((key) => (
        <rect
          key={`${key.x}-${key.y}`}
          x={key.x + KEY_GAP / 2}
          y={key.y + KEY_GAP / 2}
          width={key.width - KEY_GAP}
          height={key.height - KEY_GAP}
          rx={KEY_RADIUS}
          fill="currentColor"
        />
      ))}
    </svg>
  );
}
