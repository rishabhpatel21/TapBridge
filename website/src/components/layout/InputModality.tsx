'use client';

import { useEffect } from 'react';

const KEYBOARD_KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/**
 * Tracks whether the last input was a pointer or the keyboard and exposes it as
 * `data-input` on <html>. Pointer users already get the custom cursor frame, so the focus
 * outline is only drawn for keyboard users (see globals.css).
 */
export function InputModality() {
  useEffect(() => {
    const root = document.documentElement;
    const onPointer = () => {
      root.dataset.input = 'pointer';
    };
    const onKey = (event: KeyboardEvent) => {
      if (KEYBOARD_KEYS.has(event.key)) root.dataset.input = 'keyboard';
    };
    window.addEventListener('pointerdown', onPointer, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey);
      delete root.dataset.input;
    };
  }, []);

  return null;
}
