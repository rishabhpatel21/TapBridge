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
      question: 'Why does TapBridge ask for the camera?',
      answer:
        'Only to scan the pairing QR code on your PC. If you said no, allow the camera in your phone settings, or pair manually with the PC name and code.'
    },
    {
      question: 'My QR code will not scan. What now?',
      answer:
        'The code works once and expires after 2 minutes. On your PC choose Refresh, then scan again. Hold the phone steady with the whole code in the frame, or use manual pairing.'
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
      question: 'Can a phone lock or sleep my PC?',
      answer:
        'Only if you allow it. Lock and sleep are off by default, and the phone asks you to confirm each time.'
    },
    {
      question: 'How does the phone find my PC?',
      answer:
        'You scan the QR code once. If you turn on Let phones find this PC on Wi-Fi, paired phones can also see it under Nearby PCs. A new PC still needs its QR code.'
    },
    {
      question: 'Where are the logs?',
      answer:
        'On your PC only, in the TapBridge logs folder. Open it from Settings. Secrets are never written to them.'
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
