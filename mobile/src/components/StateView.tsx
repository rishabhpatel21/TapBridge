import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { FadeLift } from './FadeLift';
import { LottieMoment } from './LottieMoment';
import type { LottieName } from '../theme/lottie';
import { IndeterminateBar } from './IndeterminateBar';
import { useLogoEntrance } from '../hooks/useMotionStyles';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { useScreenLayout } from '../hooks/useScreenLayout';

const ART_SIZE = 84;

type IconName = React.ComponentProps<typeof Ionicons>['name'];

type Action = { label: string; onPress: () => void };

type Props = {
  icon: IconName;
  /** A small animation drawn in the disc; the icon shows when Lottie is not available. */
  art?: LottieName;
  tone?: 'neutral' | 'danger';
  title: string;
  body: string;
  hint?: string;
  primary?: Action;
  secondary?: Action;
  /** Shows a progress bar under the text, for screens that are waiting on the PC. */
  busy?: boolean;
};

// Full-screen message used for searching, lost and failed connections.
export const StateView = ({
  icon,
  art,
  tone = 'neutral',
  title,
  body,
  hint,
  primary,
  secondary,
  busy = false
}: Props) => {
  const entrance = useLogoEntrance();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const danger = tone === 'danger';
  const { landscape, tablet, columnMaxWidth } = useScreenLayout();

  return (
    <FadeLift
      style={[
        styles.wrap,
        landscape && styles.wrapLandscape,
        tablet && [styles.wrapTablet, { maxWidth: columnMaxWidth }]
      ]}
    >
      <View style={[styles.center, landscape && styles.centerLandscape]}>
        <Animated.View
          style={[
            styles.disc,
            danger && styles.discDanger,
            landscape && styles.discLandscape,
            entrance
          ]}
        >
          {art ? (
            <LottieMoment
              name={art}
              size={ART_SIZE}
              tints={{ accent: colors.accent, danger: colors.danger }}
              fallback={
                <Ionicons name={icon} size={44} color={danger ? colors.danger : colors.accent} />
              }
            />
          ) : (
            <Ionicons name={icon} size={44} color={danger ? colors.danger : colors.accent} />
          )}
        </Animated.View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>
        {busy ? <IndeterminateBar /> : null}
        {hint ? (
          <View style={styles.hint}>
            <Text style={styles.hintText}>{hint}</Text>
          </View>
        ) : null}
      </View>
      <View style={[styles.actions, landscape && styles.actionsLandscape]}>
        {primary ? (
          <Pressable style={styles.primary} onPress={primary.onPress} accessibilityRole="button">
            <Text style={styles.primaryText}>{primary.label}</Text>
          </Pressable>
        ) : null}
        {secondary ? (
          <Pressable
            style={styles.secondary}
            onPress={secondary.onPress}
            accessibilityRole="button"
          >
            <Text style={styles.secondaryText}>{secondary.label}</Text>
          </Pressable>
        ) : null}
      </View>
    </FadeLift>
  );
};

import { neuRaisedStyle, neuInsetStyle } from '../theme/shadow';
const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    wrapTablet: { width: '100%', alignSelf: 'center' },
    wrap: { flex: 1, paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
    wrapLandscape: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      paddingBottom: spacing.md
    },
    centerLandscape: { flex: 1.4 },
    discLandscape: { height: 72, width: 72, borderRadius: 36, marginBottom: spacing.xs },
    actionsLandscape: { flex: 1, justifyContent: 'center' },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
    disc: {
      height: 120,
      width: 120,
      borderRadius: 60,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.md,
      ...neuRaisedStyle(colors)
    },
    discDanger: { borderColor: colors.danger },
    title: { ...typography.display, color: colors.textPrimary, textAlign: 'center' },
    body: {
      ...typography.body,
      color: colors.textSecondary,
      textAlign: 'center',
      paddingHorizontal: spacing.md
    },
    hint: {
      alignSelf: 'stretch',
      marginTop: spacing.md,
      padding: spacing.md,
      borderRadius: radius.md,
      ...neuRaisedStyle(colors)
    },
    hintText: { ...typography.caption, color: colors.textPrimary },
    actions: { gap: spacing.sm },
    primary: {
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.accent
    },
    primaryText: { ...typography.subtitle, color: colors.onAccent },
    secondary: {
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.outlineStrong
    },
    secondaryText: { ...typography.subtitle, color: colors.textPrimary }
  });
