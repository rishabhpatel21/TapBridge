import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Icon } from './Icon';
import { LauncherItem } from '../types/launcher';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { fontFamily, typography } from '../theme/typography';

import { neuRaisedStyle, neuInsetStyle } from '../theme/shadow';
const MAX_VISIBLE_ICONS = 3;
const MAX_VISIBLE_NAMES = 2;

type Props = {
  running: LauncherItem[];
};

export const RunningCard = ({ running }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { landscape } = useScreenLayout();
  if (running.length === 0) return null;

  const names = running.slice(0, MAX_VISIBLE_NAMES).map((item) => item.name);
  const extra = running.length - names.length;
  const summary = extra > 0 ? `${names.join(' · ')} +${extra}` : names.join(' · ');

  return (
    <View
      style={[styles.card, landscape && styles.cardLandscape]}
      accessibilityLabel={`Running on PC: ${summary}`}
    >
      <View style={{ flex: 1 }}>
        <Text style={styles.eyebrow}>Running on PC</Text>
        <Text style={styles.summary} numberOfLines={1}>
          {summary}
        </Text>
      </View>
      <View style={styles.icons}>
        {running.slice(0, MAX_VISIBLE_ICONS).map((item) => (
          <View key={item.id} style={styles.iconBox}>
            <Icon icon={item.icon} size={18} />
          </View>
        ))}
      </View>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginHorizontal: spacing.md,
      marginBottom: 88,
      padding: spacing.md,
      borderRadius: radius.md,
      ...neuRaisedStyle(colors)
    },
    cardLandscape: {
      marginBottom: spacing.sm
    },
    eyebrow: {
      ...typography.caption,
      color: colors.textSecondary
    },
    summary: {
      fontFamily: fontFamily.semibold,
      fontSize: 16,
      color: colors.textPrimary
    },
    icons: {
      flexDirection: 'row',
      gap: spacing.xs
    },
    iconBox: {
      height: 28,
      width: 28,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glassStrong
    }
  });
