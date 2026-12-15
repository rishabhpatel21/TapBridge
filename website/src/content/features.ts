export type FeatureIcon =
  'apps' | 'shield' | 'pcs' | 'pages' | 'theme' | 'approve' | 'feedback' | 'network';

export interface Feature {
  icon: FeatureIcon;
  title: string;
  body: string;
}

export const FEATURES = {
  eyebrow: 'Features',
  title: 'Everything you need, nothing you do not',
  items: [
    {
      icon: 'apps',
      title: 'Your apps appear automatically',
      body: 'TapBridge finds the apps installed on your PC, with their icons, so you never type a path.'
    },
    {
      icon: 'shield',
      title: 'Secure by design',
      body: 'Encrypted, certificate-pinned connections and a unique key for every phone.'
    },
    {
      icon: 'pcs',
      title: 'Many PCs',
      body: 'Pair more than one computer and switch between them from the same app.'
    },
    {
      icon: 'pages',
      title: 'Pages of tiles',
      body: 'Group apps into categories and arrange tiles the way you work.'
    },
    {
      icon: 'theme',
      title: 'Light and dark',
      body: 'A calm Mint theme in both modes, on the phone and on the desktop.'
    },
    {
      icon: 'approve',
      title: 'Approve every phone',
      body: 'A new phone can only connect after you approve it on the PC. Revoke it any time.'
    },
    {
      icon: 'feedback',
      title: 'Launch feedback',
      body: 'See whether an app opened, and which apps are already running on your PC.'
    },
    {
      icon: 'network',
      title: 'Works offline',
      body: 'Everything stays on your home network. No internet connection is needed to launch.'
    }
  ] satisfies readonly Feature[]
};
