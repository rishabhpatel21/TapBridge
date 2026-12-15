export interface Step {
  title: string;
  body: string;
  screen: string;
  screenAlt: string;
  toast?: string;
}

export const HOW_IT_WORKS = {
  eyebrow: 'How it works',
  title: 'Three steps, then it just works',
  steps: [
    {
      title: 'Install and pair',
      body: 'Install TapBridge on your PC and phone, scan the QR code once, and approve the phone on your computer.',
      screen: '/screens/welcome.webp',
      screenAlt: 'The welcome screen of the TapBridge phone app'
    },
    {
      title: 'Pick your apps',
      body: 'Your installed apps show up on the phone automatically. Add the ones you want as tiles on your home screen.',
      screen: '/screens/add-apps.webp',
      screenAlt: 'The Add apps screen listing apps found on the PC'
    },
    {
      title: 'Tap to open',
      body: 'Tap a tile and the app opens on your PC. You get a confirmation on the phone straight away.',
      screen: '/screens/home.webp',
      screenAlt: 'The phone home screen with a grid of app tiles',
      toast: 'Opened Spotify on PC'
    }
  ] satisfies readonly Step[]
};
