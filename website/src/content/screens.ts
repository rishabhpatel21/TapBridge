export type ScreenShape = 'portrait' | 'landscape' | 'desktop';

export interface ScreenSlide {
  src: string;
  alt: string;
  caption: string;
  /** Portrait phone by default. Wide slides are a phone turned sideways or the desktop app. */
  shape?: ScreenShape;
}

export const SCREENS = {
  eyebrow: 'Screens',
  title: 'A home screen for your PC',
  slides: [
    { src: '/screens/home.webp', alt: 'Home screen with app tiles', caption: 'Home' },
    {
      src: '/screens/controls.webp',
      alt: 'Controls tab with play, pause, skip, volume, lock and sleep',
      caption: 'Controls: media, volume, lock and sleep'
    },
    {
      src: '/screens/nearby.webp',
      alt: 'Nearby PCs screen listing a paired PC and a new PC',
      caption: 'Nearby PCs'
    },
    { src: '/screens/add-apps.webp', alt: 'Add apps screen', caption: 'Add apps' },
    { src: '/screens/edit-tile.webp', alt: 'Edit tile screen', caption: 'Edit a tile' },
    { src: '/screens/security.webp', alt: 'Security settings screen', caption: 'Security' },
    {
      src: '/screens/landscape.webp',
      alt: 'Controls tab on a phone turned sideways',
      caption: 'Works in landscape',
      shape: 'landscape'
    },
    {
      src: '/screens/desktop-settings.webp',
      alt: 'The TapBridge desktop Settings screen with options for what phones can do',
      caption: 'You decide what phones can do',
      shape: 'desktop'
    },
    { src: '/screens/welcome.webp', alt: 'Welcome screen', caption: 'Pair with your PC' }
  ] satisfies readonly ScreenSlide[]
};
