export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'tapbridge-theme';
export const DEFAULT_THEME: Theme = 'dark';

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}

/** Stored choice wins, then the system preference, then the default. */
export function resolveTheme(stored: string | null, prefersLight: boolean): Theme {
  if (isTheme(stored)) return stored;
  return prefersLight ? 'light' : DEFAULT_THEME;
}

export function nextTheme(current: Theme): Theme {
  return current === 'dark' ? 'light' : 'dark';
}

export const LOADER_SEEN_KEY = 'tapbridge-loader-seen';

/**
 * Inline script run before first paint. It sets the theme (no flash), marks
 * JavaScript as available (so scroll-reveal content is never hidden without
 * it) and marks the intro loader as skippable (repeat visit or reduced motion).
 * Mirrors resolveTheme; a string because it runs before hydration.
 */
export const PRE_PAINT_SCRIPT = `(function(){var d=document.documentElement;d.dataset.js='1';try{var s=localStorage.getItem('${THEME_STORAGE_KEY}');d.dataset.theme=(s==='light'||s==='dark')?s:(matchMedia('(prefers-color-scheme: light)').matches?'light':'${DEFAULT_THEME}');}catch(e){d.dataset.theme='${DEFAULT_THEME}';}try{if(sessionStorage.getItem('${LOADER_SEEN_KEY}')==='1'||matchMedia('(prefers-reduced-motion: reduce)').matches){d.dataset.loader='skip';}}catch(e){}})();`;
