export type ThemeColors = {
  bg: string;
  bgElevated: string;
  panel: string;
  glass: string;
  glassStrong: string;
  textPrimary: string;
  textSecondary: string;
  accent: string;
  accentStrong: string;
  accentWarm: string;
  accentCool: string;
  onAccent: string;
  danger: string;
  /** Text and icons on a solid `danger` fill. */
  onDanger: string;
  warning: string;
  success: string;
  outline: string;
  outlineStrong: string;
  /** Soft UI: light edge of a raised surface and dark edge of its shadow. */
  neuHighlight: string;
  neuShade: string;
};

// Mint theme: Mint is the one accent, Ink and Paper carry the neutrals,
// Forest is the readable mint-family text colour on light surfaces.
export const darkColors: ThemeColors = {
  bg: '#1c1c1c',
  bgElevated: '#1c1c1c',
  panel: '#1c1c1c',
  glass: 'rgba(250, 249, 245, 0.06)',
  glassStrong: 'rgba(250, 249, 245, 0.12)',
  textPrimary: '#faf9f5',
  textSecondary: '#9b9a95',
  accent: '#dbfac4',
  accentStrong: '#9cc188',
  accentWarm: '#e8c46a',
  accentCool: '#9cc188',
  onAccent: '#080808',
  danger: '#ff6b6b',
  onDanger: '#080808',
  warning: '#f6c453',
  success: '#9cc188',
  outline: 'rgba(250, 249, 245, 0.12)',
  outlineStrong: 'rgba(250, 249, 245, 0.22)',
  neuHighlight: 'rgba(250, 249, 245, 0.14)',
  neuShade: 'rgba(0, 0, 0, 0.9)'
};

export const lightColors: ThemeColors = {
  bg: '#ecebe5',
  bgElevated: '#ecebe5',
  panel: '#ecebe5',
  glass: 'rgba(8, 8, 8, 0.04)',
  glassStrong: 'rgba(8, 8, 8, 0.08)',
  textPrimary: '#080808',
  textSecondary: '#6a6a64',
  accent: '#080808',
  accentStrong: '#285718',
  accentWarm: '#b8860b',
  accentCool: '#285718',
  onAccent: '#dbfac4',
  danger: '#d1243f',
  onDanger: '#ffffff',
  warning: '#b7791f',
  success: '#285718',
  outline: 'rgba(8, 8, 8, 0.12)',
  outlineStrong: 'rgba(8, 8, 8, 0.22)',
  neuHighlight: 'rgba(255, 255, 255, 0.95)',
  neuShade: 'rgba(143, 140, 128, 0.4)'
};
