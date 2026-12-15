export type PlatformId = 'windows' | 'macos' | 'linux';

export interface Platform {
  id: PlatformId;
  label: string;
  title: string;
  requirement: string;
}

export const DOWNLOAD = {
  eyebrow: 'Download',
  title: 'Get TapBridge on your PC and phone',
  status: 'Coming soon',
  statusNote:
    'Installers and store listings are on the way. Star the project on GitHub to follow along.',
  phoneTitle: 'On your phone',
  stores: ['Google Play', 'App Store']
} as const;

export const PLATFORMS: readonly Platform[] = [
  {
    id: 'windows',
    label: 'Windows',
    title: 'TapBridge for Windows',
    requirement: 'Windows 10 or later'
  },
  {
    id: 'macos',
    label: 'macOS',
    title: 'TapBridge for macOS',
    requirement: 'macOS 12 or later'
  },
  {
    id: 'linux',
    label: 'Linux',
    title: 'TapBridge for Linux',
    requirement: 'Most desktop distributions'
  }
];
