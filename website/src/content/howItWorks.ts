import type { Pose } from '@/lib/steps';

export interface Companion {
  kind: 'approve' | 'pc';
  title: string;
  body: string;
  action?: string;
}

export interface Step {
  label: string;
  title: string;
  body: string;
  screen: string;
  screenAlt: string;
  /** Shown over the phone screen while this step is active. */
  waiting?: string;
  toast?: string;
  /** A card beside the phone on wide screens. */
  companion?: Companion;
  /** Where the phone rests while this step is active. */
  pose: Pose;
}

export const HOW_IT_WORKS = {
  eyebrow: 'How it works',
  title: 'Five taps from install to open',
  steps: [
    {
      label: '01 · Pair',
      title: 'Scan once to pair',
      body: 'Open TapBridge on your PC, scan the QR code with your phone, and the two find each other over your Wi-Fi.',
      screen: '/screens/welcome.webp',
      screenAlt: 'The welcome screen of the TapBridge phone app',
      pose: { yaw: -14, pitch: 6, roll: -2 }
    },
    {
      label: '02 · Approve',
      title: 'Approve it on your PC',
      body: 'Nothing connects until you say so. Your PC asks, you approve the phone, and a private key is shared for good.',
      screen: '/screens/welcome.webp',
      screenAlt: 'The phone waiting for approval from the PC',
      waiting: 'Waiting for approval on your PC',
      companion: {
        kind: 'approve',
        title: 'Allow this phone?',
        body: 'A phone wants to control this PC.',
        action: 'Approve'
      },
      pose: { yaw: 12, pitch: 4, roll: 0 }
    },
    {
      label: '03 · Pick',
      title: 'Pick your apps',
      body: 'Your installed apps show up on the phone on their own. Choose the ones you want within reach.',
      screen: '/screens/add-apps.webp',
      screenAlt: 'The Add apps screen listing apps found on the PC',
      pose: { yaw: -10, pitch: 6, roll: 1 }
    },
    {
      label: '04 · Arrange',
      title: 'Arrange your tiles',
      body: 'Name them, colour them and put them where your thumb expects them. Your home screen, your way.',
      screen: '/screens/edit-tile.webp',
      screenAlt: 'The tile editor on the phone',
      pose: { yaw: 12, pitch: 4, roll: -1 }
    },
    {
      label: '05 · Tap',
      title: 'Tap to open',
      body: 'Tap a tile and the app opens on your PC. You get a confirmation on the phone straight away.',
      screen: '/screens/home.webp',
      screenAlt: 'The phone home screen with a grid of app tiles',
      toast: 'Opened Spotify on PC',
      companion: {
        kind: 'pc',
        title: 'Spotify',
        body: 'Opened from your phone'
      },
      pose: { yaw: -6, pitch: 6, roll: 0 }
    }
  ] satisfies readonly Step[]
};
