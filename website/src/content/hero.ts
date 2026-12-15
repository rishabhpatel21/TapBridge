export const HERO = {
  chip: 'Pair in under 30 seconds',
  title: 'Your PC, one tap away',
  subtitle:
    'Pair your phone once with a QR code, then open any app on your computer from a home screen of tiles you choose. Private, fast, no account.',
  primaryCta: { label: 'Download for Windows', href: '/#download' },
  secondaryCta: { label: 'Get the phone app', href: '/#download' },
  note: 'Windows 10+ · macOS · Linux · Free · No account'
} as const;

/** Decorative floating tiles around the hero mockup. */
export const HERO_TILES = [
  { letter: 'C', label: 'Chrome' },
  { letter: 'V', label: 'VS Code' },
  { letter: 'S', label: 'Spotify' },
  { letter: 'D', label: 'Discord' },
  { letter: 'O', label: 'OBS' }
] as const;
