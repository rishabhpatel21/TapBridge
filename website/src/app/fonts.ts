import localFont from 'next/font/local';

export const geist = localFont({
  src: '../assets/fonts/geist-latin-wght-normal.woff2',
  variable: '--font-geist',
  weight: '100 900',
  display: 'swap'
});

export const geistMono = localFont({
  src: '../assets/fonts/geist-mono-latin-wght-normal.woff2',
  variable: '--font-geist-mono',
  weight: '100 900',
  display: 'swap'
});
