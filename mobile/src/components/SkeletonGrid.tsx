import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

const COLUMNS = 4;
const ROWS = 3;

type Props = {
  title: string;
  subtitle?: string;
  footnote?: string;
};

// Placeholder tiles shown while the saved apps or the PC's app list load.
export const SkeletonGrid = ({ title, subtitle, footnote }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{title}</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      <View style={styles.grid} accessibilityLabel="Loading">
        {Array.from({ length: COLUMNS * ROWS }, (_, index) => (
          <View key={index} style={styles.cell}>
            <View style={styles.tile} />
            <View style={styles.label} />
          </View>
        ))}
      </View>
      {footnote ? <Text style={styles.footnote}>{footnote}</Text> : null}
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    wrap: { flex: 1, paddingHorizontal: spacing.md },
    title: { ...typography.display, color: colors.textPrimary },
    subtitle: { ...typography.body, color: colors.textSecondary, marginTop: spacing.xxs },
    grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.lg },
    cell: { width: `${100 / COLUMNS}%`, alignItems: 'center', paddingVertical: spacing.sm },
    tile: { height: 64, width: 64, borderRadius: radius.md, backgroundColor: colors.glassStrong },
    label: {
      height: 8,
      width: 36,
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
