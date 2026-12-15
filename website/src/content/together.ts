export const TOGETHER = {
  id: 'together',
  eyebrow: 'Together',
  title: 'One tap, every screen in step',
  description:
    'Tap a tile on your phone and the app opens on your PC. Your other screens show it straight away.',
  pcName: 'Living Room PC',
  launched: { letter: 'S', label: 'Spotify' },
  toast: 'Opened Spotify on PC',
  devices: [
    { name: 'Phone', caption: 'Your remote. Tap a tile to launch.' },
    { name: 'PC', caption: 'Opens the app, no account and no cloud.' },
    { name: 'iPad', caption: 'A bigger remote. Tablet layout coming soon.' }
  ],
  tabs: ['Work', 'Games', 'Media'],
  /** Tiles on the iPad screen. The launched app is highlighted when it opens. */
  tiles: [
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
