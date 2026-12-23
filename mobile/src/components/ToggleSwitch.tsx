import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { neuInsetEdge } from '../theme/shadow';

const TRACK_WIDTH = 44;
const TRACK_HEIGHT = 24;
const THUMB_SIZE = 18;
const THUMB_INSET = 3;

type Props = { on: boolean };

/**
 * The look of a switch: an accent track with an on-accent thumb when on, an inset track with a
 * secondary-colour thumb when off. It does nothing by itself; the row around it is the button.
 */
export const ToggleSwitch = ({ on }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View
      style={[styles.track, on ? styles.trackOn : styles.trackOff]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <View style={[styles.thumb, on ? styles.thumbOn : styles.thumbOff]} />
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    track: {
      width: TRACK_WIDTH,
      height: TRACK_HEIGHT,
      borderRadius: TRACK_HEIGHT / 2,
      paddingHorizontal: THUMB_INSET,
      justifyContent: 'center'
    },
    trackOn: { backgroundColor: colors.accent, alignItems: 'flex-end' },
    trackOff: { backgroundColor: colors.bg, alignItems: 'flex-start', ...neuInsetEdge(colors) },
    thumb: { width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: THUMB_SIZE / 2 },
    thumbOn: { backgroundColor: colors.onAccent },
    thumbOff: { backgroundColor: colors.textSecondary }
  });
