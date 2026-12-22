export type ScreenShape = 'portrait' | 'landscape';

export interface ScreenSlide {
  src: string;
  alt: string;
  caption: string;
  /** Portrait phone by default. Wide slides are a phone turned sideways. */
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
    {
      src: '/screens/scenes.webp',
      alt: 'Home screen with two scene tiles, Stream and Chill, that open several apps at once',
      caption: 'Scenes: one tap, several apps'
    },
    { src: '/screens/add-apps.webp', alt: 'Add apps screen', caption: 'Add apps' },
    { src: '/screens/security.webp', alt: 'Security settings screen', caption: 'Security' },
    {
      src: '/screens/landscape.webp',
      alt: 'Controls tab on a phone turned sideways',
      caption: 'Works in landscape',
      shape: 'landscape'
    },
    {
      src: '/screens/landscape-home.webp',
      alt: 'Home screen with app tiles on a phone turned sideways',
      caption: 'Home, sideways',
      shape: 'landscape'
    },
    {
      src: '/screens/landscape-scenes.webp',
      alt: 'Home screen with scene tiles on a phone turned sideways',
      caption: 'Scenes, sideways',
      shape: 'landscape'
    },
    {
      src: '/screens/landscape-add-apps.webp',
      alt: 'Add apps screen on a phone turned sideways',
      caption: 'Add apps, sideways',
      shape: 'landscape'
    },
    {
      src: '/screens/landscape-feedback.webp',
      alt: 'Home screen on a phone turned sideways with a message that Spotify opened on the PC',
      caption: 'Launch feedback, sideways',
      shape: 'landscape'
    },
    {
      src: '/screens/landscape-nearby.webp',
      alt: 'Nearby PCs screen on a phone turned sideways',
      caption: 'Nearby PCs, sideways',
      shape: 'landscape'
    }
  ] satisfies readonly ScreenSlide[]
};
