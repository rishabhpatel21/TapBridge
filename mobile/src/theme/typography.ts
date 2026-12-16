// Geist family names as registered by useFonts in App.tsx. Custom fonts
// carry their weight in the family name, so fontWeight is not used.
export const fontFamily = {
  regular: 'Geist_400Regular',
  medium: 'Geist_500Medium',
  semibold: 'Geist_600SemiBold',
  bold: 'Geist_700Bold',
  mono: 'GeistMono_500Medium'
};

export const typography = {
  display: {
    fontSize: 28,
    fontFamily: fontFamily.bold,
    letterSpacing: 0.4
  },
  title: {
    fontSize: 20,
    fontFamily: fontFamily.bold,
    letterSpacing: 0.2
  },
  subtitle: {
    fontSize: 16,
    fontFamily: fontFamily.semibold
  },
  body: {
    fontSize: 14,
    fontFamily: fontFamily.medium
  },
  label: {
    fontSize: 12,
    fontFamily: fontFamily.semibold,
    letterSpacing: 0.3
  },
  caption: {
    fontSize: 11,
    fontFamily: fontFamily.medium,
    letterSpacing: 0.3
  }
};
