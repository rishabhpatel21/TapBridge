import { Platform, ViewStyle } from 'react-native';
import type { ThemeColors } from './colors';

export const NEU_SHADE_OFFSET = 6;
export const NEU_SHADE_RADIUS = 14;
export const NEU_HIGHLIGHT_OFFSET = -4;
export const NEU_HIGHLIGHT_RADIUS = 11;
const NEU_ANDROID_ELEVATION = 6;

/** Dark half of a soft UI raised surface. The light half is drawn by NeuView's outer layer. */
export const neuShade = (colors: ThemeColors): ViewStyle =>
  Platform.select<ViewStyle>({
    ios: {
      shadowColor: colors.neuShade,
      shadowOpacity: 1,
      shadowRadius: NEU_SHADE_RADIUS,
      shadowOffset: { width: NEU_SHADE_OFFSET, height: NEU_SHADE_OFFSET }
    },
    android: { elevation: NEU_ANDROID_ELEVATION }
  }) ?? {};

/** Light half of a soft UI raised surface (iOS only; Android has a single elevation shadow). */
export const neuHighlight = (colors: ThemeColors): ViewStyle =>
  Platform.select<ViewStyle>({
    ios: {
      shadowColor: colors.neuHighlight,
      shadowOpacity: 1,
      shadowRadius: NEU_HIGHLIGHT_RADIUS,
      shadowOffset: { width: NEU_HIGHLIGHT_OFFSET, height: NEU_HIGHLIGHT_OFFSET }
    }
  }) ?? {};

/** Kept for components that only need one soft shadow. */
export const softShadow = {
  ...Platform.select({
    ios: {
      shadowColor: '#000',
      shadowOpacity: 0.35,
      shadowRadius: NEU_SHADE_RADIUS,
      shadowOffset: { width: NEU_SHADE_OFFSET, height: NEU_SHADE_OFFSET }
    },
    android: {
      elevation: NEU_ANDROID_ELEVATION
    }
  })
};

/**
 * Edges use one colour all the way round. With a different colour per side, Android cuts the
 * line off partway round each corner, and text inputs end up with only one of the colours.
 */
const edge = (color: string): ViewStyle => ({ borderWidth: 1, borderColor: color });

/**
 * Light edge for raised surfaces. Android draws a single black elevation shadow, which
 * disappears on the dark surface, so the edge is what makes a raised surface read there.
 */
export const neuRaisedEdge = (colors: ThemeColors): ViewStyle => edge(colors.neuHighlight);

/** Dark edge for pressed-in surfaces: inputs, wells and tracks. */
export const neuInsetEdge = (colors: ThemeColors): ViewStyle => edge(colors.neuShade);

/** Raised look for views that cannot be wrapped in NeuView. */
export const neuRaisedStyle = (colors: ThemeColors): ViewStyle => ({
  backgroundColor: colors.panel,
  ...neuRaisedEdge(colors),
  ...neuShade(colors)
});

/** Pressed-in look for inputs, wells and tracks. */
export const neuInsetStyle = (colors: ThemeColors): ViewStyle => ({
  backgroundColor: colors.bg,
  ...neuInsetEdge(colors)
});
