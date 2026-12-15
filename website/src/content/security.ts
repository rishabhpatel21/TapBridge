export const SECURITY = {
  eyebrow: 'Security',
  title: 'Your PC and phone talk directly',
  description:
    'No cloud, no account, no middleman. Your phone connects to your PC over your own Wi-Fi.',
  diagram: {
    phone: 'Your phone',
    link: 'Pinned TLS',
    pc: 'Your PC',
    note: 'Same Wi-Fi only'
  },
  points: [
    {
      title: 'Owner approval',
      body: 'A new phone can only connect after you approve it on the PC. Pairing codes work once and expire in 2 minutes.'
    },
    {
      title: 'Per-phone keys',
      body: 'Each phone gets its own secret and proves it on every connection. Revoke one phone without touching the others.'
    },
    {
      title: 'No shell commands',
      body: 'TapBridge only opens apps from your list and the websites you allow. It never runs commands sent from the phone.'
    },
    {
      title: 'No account',
      body: 'Nothing to sign up for and nothing stored in the cloud. Your secrets stay in your phone and PC secure storage.'
    }
  ]
} as const;
