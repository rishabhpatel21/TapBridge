import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, THEME_INIT_SCRIPT, isTheme, nextTheme, resolveTheme } from './theme';

describe('theme helpers', () => {
  it('accepts only light and dark', () => {
    expect(isTheme('light')).toBe(true);
    expect(isTheme('dark')).toBe(true);
    expect(isTheme('sepia')).toBe(false);
    expect(isTheme(null)).toBe(false);
  });

  it('prefers a stored choice over the system preference', () => {
    expect(resolveTheme('dark', true)).toBe('dark');
    expect(resolveTheme('light', false)).toBe('light');
  });

  it('falls back to system preference, then the default', () => {
    expect(resolveTheme(null, true)).toBe('light');
    expect(resolveTheme(null, false)).toBe(DEFAULT_THEME);
    expect(resolveTheme('garbage', false)).toBe(DEFAULT_THEME);
  });

  it('toggles between themes', () => {
    expect(nextTheme('dark')).toBe('light');
    expect(nextTheme('light')).toBe('dark');
  });

  it('keeps the init script on the same storage key', () => {
    expect(THEME_INIT_SCRIPT).toContain('tapbridge-theme');
  });
});
