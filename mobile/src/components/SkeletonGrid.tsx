import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import Animated from 'react-native-reanimated';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { useShimmer } from '../hooks/useMotionStyles';
import { scaled } from '../services/tileScale';

const ROWS = 3;
const TILE_PX = 64;
const LABEL_WIDTH_PX = 36;

type Props = {
  title: string;
  subtitle?: string;
  footnote?: string;
};

// Placeholder tiles shown while the saved apps or the PC's app list load.
export const SkeletonGrid = ({ title, subtitle, footnote }: Props) => {
  const { colors } = useTheme();
  const { columns, tileScale } = useScreenLayout();
  const shimmer = useShimmer();
  const styles = useMemo(
    () => createStyles(colors, columns, tileScale),
    [colors, columns, tileScale]
  );

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      <Animated.View style={[styles.grid, shimmer]} accessibilityLabel="Loading">
        {Array.from({ length: columns * ROWS }, (_, index) => (
          <View key={index} style={styles.cell}>
            <View style={styles.tile} />
            <View style={styles.label} />
          </View>
        ))}
      </Animated.View>
      {footnote ? <Text style={styles.footnote}>{footnote}</Text> : null}
    </View>
  );
};

const createStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  columns: number,
  tileScale: number
) =>
  StyleSheet.create({
    wrap: { flex: 1, paddingHorizontal: spacing.md },
    title: { ...typography.display, color: colors.textPrimary },
    subtitle: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xxs },
    grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.lg },
    cell: { width: `${100 / columns}%`, alignItems: 'center', paddingVertical: spacing.sm },
    tile: {
      height: scaled(TILE_PX, tileScale),
      width: scaled(TILE_PX, tileScale),
      borderRadius: radius.md,
      backgroundColor: colors.glassStrong
    },
    label: {
      height: 8,
      width: scaled(LABEL_WIDTH_PX, tileScale),
      borderRadius: 4,
      marginTop: spacing.xs,
      backgroundColor: colors.glass
    },
    footnote: {
      ...typography.caption,
      textAlign: 'center',
      color: colors.textSecondary,
      marginTop: 'auto',
      paddingBottom: spacing.lg
    }
  });
