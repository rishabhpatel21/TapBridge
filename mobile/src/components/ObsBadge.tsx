import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { neuInsetStyle } from '../theme/shadow';
import { spacing } from '../theme/spacing';
import { fontFamily } from '../theme/typography';
import { type BadgeInfo, badgeLabel } from '../services/obsBadge';

const BADGE_WIDTH = 104;
const BADGE_HEIGHT = 44;
const MARK_SIZE = 7;
const MARK_RADIUS = 2;
const TEXT_SIZE = 11;

type Props = {
  info: BadgeInfo;
  onPress: () => void;
};

/**
 * The inset pill on the PC pill: LIVE and REC with how long each has run. One running shows one
 * centred row. It is its own button and opens the OBS controls.
 */
export const ObsBadge = ({ info, onPress }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (info.live === null && info.rec === null) return null;
  return (
    <Pressable
      onPress={onPress}
      style={styles.badge}
      accessibilityRole="button"
      accessibilityLabel={badgeLabel(info)}
    >
      {info.live !== null ? (
        <View style={styles.row}>
          <View style={[styles.dot, { backgroundColor: colors.danger }]} />
          <Text style={[styles.text, { color: colors.danger }]} numberOfLines={1}>
            {info.live}
          </Text>
        </View>
      ) : null}
      {info.rec !== null ? (
        <View style={styles.row}>
          <View style={[styles.square, { backgroundColor: colors.danger }]} />
          <Text style={[styles.text, { color: colors.textPrimary }]} numberOfLines={1}>
            {info.rec}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    badge: {
      width: BADGE_WIDTH,
      height: BADGE_HEIGHT,
      flexShrink: 0,
      justifyContent: 'center',
      alignItems: 'center',
      gap: 2,
      paddingHorizontal: spacing.xs,
      borderRadius: BADGE_HEIGHT / 2,
      ...neuInsetStyle(colors)
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    dot: { width: MARK_SIZE, height: MARK_SIZE, borderRadius: MARK_SIZE / 2 },
    square: { width: MARK_SIZE, height: MARK_SIZE, borderRadius: MARK_RADIUS },
    text: {
      fontFamily: fontFamily.bold,
      fontSize: TEXT_SIZE,
      letterSpacing: 0.3,
      fontVariant: ['tabular-nums']
    }
  });
