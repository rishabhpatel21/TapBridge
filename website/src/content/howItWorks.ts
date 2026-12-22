import type { Pose } from '@/lib/steps';

export interface Companion {
  kind: 'approve' | 'pc';
  title: string;
  body: string;
  action?: string;
  /** The screen of the step the card appears with. Defaults to the first. */
  appearsAtScreen?: number;
}

export interface StepScreen {
  /** Dark-theme screenshot. The light one is `<name>-light.webp` next to it. */
  src: string;
  alt: string;
  /** Short name of what the screen shows, for the step's progress dots. */
  caption: string;
}

export interface Step {
  label: string;
  title: string;
  body: string;
  /** A short extra line under the body, for an option the main path does not need. */
  note?: string;
  /** The screens of this step in scroll order. Each new screen covers the one before. */
  screens: readonly [StepScreen, ...StepScreen[]];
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
      body: 'Open TapBridge on your PC, tap Pair with your PC and scan the QR code. The two find each other over your Wi-Fi.',
      note: 'Cannot scan? Tap "Can\'t scan?" on the phone, then type the last number of the PC address and the code your PC shows.',
      screens: [
        {
          src: '/screens/welcome.webp',
          alt: 'The welcome screen of the TapBridge phone app',
          caption: 'Welcome'
        },
        {
          src: '/screens/help.webp',
          alt: 'The How pairing works sheet, with three short steps',
          caption: 'How pairing works'
        },
        {
          src: '/screens/camera.webp',
          alt: 'The screen that asks to allow the camera for scanning',
          caption: 'Allow the camera'
        },
        {
          src: '/screens/scan.webp',
          alt: 'The QR scanner, ready to scan the code on the PC',
          caption: 'Scan the QR code'
        }
      ],
      pose: { yaw: -14, pitch: 6, roll: -2 }
    },
    {
      label: '02 · Approve',
      title: 'Approve it on your PC',
      body: 'Nothing connects until you say so. Check that the codes match, then approve the phone on your PC. A private key is shared for good.',
      screens: [
        {
          src: '/screens/waiting.webp',
          alt: 'The phone waiting for approval from the PC',
          caption: 'Waiting for approval'
        }
      ],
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
      screens: [
        {
          src: '/screens/loading.webp',
          alt: 'The phone finding the apps installed on the PC',
          caption: 'Finding your apps'
        },
        {
          src: '/screens/add-apps.webp',
          alt: 'The Add apps screen listing apps found on the PC',
          caption: 'Add apps'
        }
      ],
      pose: { yaw: -10, pitch: 6, roll: 1 }
    },
    {
      label: '04 · Arrange',
      title: 'Arrange your tiles',
      body: 'Name them, colour them and put them where your thumb expects them. Group tiles into a scene to open several apps with one tap.',
      screens: [
        {
          src: '/screens/home.webp',
          alt: 'The phone home screen with a grid of app tiles',
          caption: 'Home screen'
        },
        {
          src: '/screens/edit-tile.webp',
          alt: 'The tile editor on the phone',
          caption: 'Edit a tile'
        },
        {
          src: '/screens/scenes.webp',
          alt: 'The home screen with scene tiles that open several apps in one tap',
          caption: 'Group tiles into scenes'
        }
      ],
      pose: { yaw: 12, pitch: 4, roll: -1 }
    },
    {
      label: '05 · Tap',
      title: 'Tap to open',
      body: 'Tap a tile and the app opens on your PC. You get a confirmation on the phone straight away.',
      screens: [
        {
          src: '/screens/home.webp',
          alt: 'The phone home screen, ready to tap a tile',
          caption: 'Tap a tile'
        },
        {
          src: '/screens/feedback.webp',
          alt: 'The phone confirming that Spotify opened on the PC',
          caption: 'Launch feedback'
        }
      ],
      companion: {
        kind: 'pc',
        title: 'Spotify',
        body: 'Opened from your phone',
        appearsAtScreen: 1
      },
      pose: { yaw: -6, pitch: 6, roll: 0 }
    }
  ] satisfies readonly Step[]
};

export interface SequenceEntry {
  stepIndex: number;
  screenIndex: number;
  pose: Pose;
}

/** A later screen of a step rests with the phone turned the other way, so each turn looks fresh. */
export function screenPose(stepPose: Pose, screenIndex: number): Pose {
  const sign = screenIndex % 2 === 0 ? 1 : -1;
  return { yaw: stepPose.yaw * sign, pitch: stepPose.pitch, roll: stepPose.roll * sign };
}

/** Every screen of every step in scroll order. The phone rests on each, then turns to the next. */
export const SCREEN_SEQUENCE: readonly SequenceEntry[] = HOW_IT_WORKS.steps.flatMap(
  (step, stepIndex) =>
    step.screens.map((_, screenIndex) => ({
      stepIndex,
      screenIndex,
      pose: screenPose(step.pose, screenIndex)
    }))
);

/** Where a screen sits in the whole sequence. */
export function sequenceIndex(stepIndex: number, screenIndex: number): number {
  const found = SCREEN_SEQUENCE.findIndex(
    (entry) => entry.stepIndex === stepIndex && entry.screenIndex === screenIndex
  );
  return Math.max(0, found);
}
