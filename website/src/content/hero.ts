export const HERO = {
  chip: 'Pair in under 30 seconds',
  title: 'Your PC, one tap away',
  subtitle:
    'Pair your phone once with a QR code, then open any app on your computer from a home screen of tiles you choose. Private, fast, no account.',
  primaryCta: { label: 'Download for Windows', href: '/#download' },
  secondaryCta: { label: 'Get the phone app', href: '/#download' },
  note: 'Windows 10+ · macOS · Linux · Free · No account'
} as const;

/** What the hero device scene shows. The same launch plays on all three screens. */
export const HERO_SCENE = {
  pcName: 'Living Room PC',
  launched: { letter: 'S', label: 'Spotify' },
  notice: { title: 'TapBridge', body: 'Opened Spotify on PC' },
  tabs: ['Work', 'Games', 'Media'],
  ipadLabel: 'The TapBridge app on an iPad',
  ipadTiles: [
    { letter: 'C', label: 'Chrome' },
    { letter: 'V', label: 'VS Code' },
    { letter: 'S', label: 'Spotify' },
    { letter: 'D', label: 'Discord' },
    { letter: 'S', label: 'Steam' },
    { letter: 'O', label: 'OBS' },
    { letter: 'F', label: 'Figma' },
    { letter: 'N', label: 'Notepad' },
    { letter: 'T', label: 'Terminal' },
    { letter: 'S', label: 'Slack' },
    { letter: 'W', label: 'Word' },
    { letter: 'P', label: 'Photoshop' }
  ]
} as const;
