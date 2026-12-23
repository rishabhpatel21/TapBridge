import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FadeLift } from './FadeLift';
import { Icon } from './Icon';
import { LauncherItem } from '../types/launcher';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { fontFamily, typography } from '../theme/typography';
import { cardSummary } from '../services/runningApps';

import { neuRaisedStyle } from '../theme/shadow';
const MAX_VISIBLE_ICONS = 3;

type Props = {
  running: LauncherItem[];
  /** True when the PC said it can list and manage the apps open on it. */
  canManage: boolean;
  onPress: () => void;
};

export const RunningCard = ({ running, canManage, onPress }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { landscape } = useScreenLayout();
  const summary = cardSummary(
    running.map((item) => item.name),
    canManage
  );
  if (summary === null) return null;

  return (
    <FadeLift>
      <Pressable
        style={({ pressed }) => [
          styles.card,
          landscape && styles.cardLandscape,
          pressed && styles.pressed
        ]}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Running on PC: ${summary}`}
        accessibilityHint="Opens the list of apps open on your PC"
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
        <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
      </Pressable>
    </FadeLift>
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
    pressed: { opacity: 0.85 },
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
