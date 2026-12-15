export interface ScreenSlide {
  src: string;
  alt: string;
  caption: string;
}

export const SCREENS = {
  eyebrow: 'Screens',
  title: 'A home screen for your PC',
  slides: [
    { src: '/screens/home.webp', alt: 'Home screen with app tiles', caption: 'Home' },
    { src: '/screens/add-apps.webp', alt: 'Add apps screen', caption: 'Add apps' },
    { src: '/screens/edit-tile.webp', alt: 'Edit tile screen', caption: 'Edit a tile' },
    { src: '/screens/security.webp', alt: 'Security settings screen', caption: 'Security' },
    { src: '/screens/welcome.webp', alt: 'Welcome screen', caption: 'Pair with your PC' }
  ] satisfies readonly ScreenSlide[]
};
