import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Icon } from './Icon';
import type { IconSpec } from '../types/launcher';
import { useTheme } from '../theme/ThemeContext';
import { fontFamily } from '../theme/typography';
import { firstLetter } from '../services/runningApps';

type Props = {
  name: string;
  /** The app's own icon when the phone has one. Without it the first letter is shown. */
  icon?: IconSpec | null;
  size: number;
};

/** An app icon on a soft tile, or its first letter on an accent tile. */
export const AppIconTile = ({ name, icon, size }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const box = { height: size, width: size, borderRadius: Math.round(size * 0.28) };
  if (icon) {
    return (
      <View style={[styles.tile, styles.iconTile, box]} importantForAccessibility="no">
        <Icon icon={icon} size={Math.round(size * 0.66)} />
      </View>
    );
  }
  return (
    <View style={[styles.tile, styles.letterTile, box]} importantForAccessibility="no">
      <Text style={[styles.letter, { fontSize: Math.round(size * 0.44) }]}>
        {firstLetter(name)}
      </Text>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    tile: { alignItems: 'center', justifyContent: 'center' },
    iconTile: { backgroundColor: colors.glassStrong },
    letterTile: { backgroundColor: colors.accent },
    letter: { fontFamily: fontFamily.bold, color: colors.onAccent }
  });
