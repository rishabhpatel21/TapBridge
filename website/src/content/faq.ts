export interface FaqItem {
  question: string;
  answer: string;
}

export const FAQ = {
  label: 'FAQ',
  title: 'Help center',
  category: 'Common questions',
  contactPrompt: 'Got more questions?',
  items: [
    {
      question: 'Do I need an account?',
      answer:
        'No. You pair your phone by scanning a QR code on your PC. There is nothing to sign up for and nothing is stored in the cloud.'
    },
    {
      question: 'Does it work away from home?',
      answer:
        'TapBridge works over your local network, so your phone and PC need to be on the same Wi-Fi. That is also why it needs no internet connection and no server of ours.'
    },
    {
      question: 'Which PCs are supported?',
      answer:
        'The PC app is built for Windows, macOS and Linux. It finds the apps installed on your computer on each system. Installers are coming soon.'
    },
    {
      question: 'Can someone else control my PC?',
      answer:
        'Not without you. Every phone has to be approved on the PC, the pairing QR code works once and expires after 2 minutes, and each phone has its own secret. TapBridge only opens apps from your list, never arbitrary commands, and you can revoke a phone at any time.'
    },
    {
      question: 'What if I lose my phone?',
      answer:
        'Open TapBridge on your PC, go to Devices and revoke that phone. It can no longer connect, and your other phones keep working.'
    },
    {
      question: 'Is it free?',
      answer: 'Yes, TapBridge is free to use, and the source code is on GitHub.'
    }
  ] satisfies readonly FaqItem[]
};
