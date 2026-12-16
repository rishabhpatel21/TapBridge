import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';

const REASSURANCES = ['No account', 'Stays on Wi-Fi', 'Encrypted'];
const PC_TILES = 6;
const PHONE_TILES = 6;
const MONITOR_WIDTH = 176;
const MONITOR_HEIGHT = 112;
const PHONE_WIDTH = 92;
const PHONE_HEIGHT = 168;
const LINK_SIZE = 40;

type Props = {
  onPair: () => void;
  onHelp: () => void;
};

type TilesProps = { count: number; width: number; height: number; tileStyle: object };

const Tiles = ({ count, width, height, tileStyle }: TilesProps) => (
  <>
    {Array.from({ length: count }, (_, index) => (
      <View key={index} style={[tileStyle, { width, height }]} />
    ))}
  </>
);

export const WelcomeHero = ({ onPair, onHelp }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { landscape } = useScreenLayout();

  return (
    <View style={[styles.wrap, landscape && styles.wrapLandscape]}>
      <View
        style={styles.illustration}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View style={styles.monitorColumn}>
          <View style={styles.monitor}>
            <View style={styles.monitorGrid}>
              <Tiles count={PC_TILES} width={40} height={36} tileStyle={styles.tile} />
            </View>
          </View>
          <View style={styles.standNeck} />
          <View style={styles.standBase} />
        </View>
        <View style={styles.link}>
          <Ionicons name="flash" size={16} color={colors.accent} />
        </View>
        <View style={styles.phone}>
          <View style={styles.notch} />
          <View style={styles.phoneGrid}>
            <Tiles count={PHONE_TILES} width={32} height={36} tileStyle={styles.tile} />
          </View>
        </View>
      </View>

      <View style={[styles.copy, landscape && styles.copyLandscape]}>
        <Text style={styles.headline}>Your PC,{'\n'}one tap away</Text>
        <Text style={styles.body}>
          Pair once with a QR code, then open any app on your computer straight from your phone.
        </Text>
        <View style={styles.chips}>
          {REASSURANCES.map((label) => (
            <View key={label} style={styles.chip}>
              <Text style={styles.chipText}>{label}</Text>
            </View>
          ))}
        </View>

        <Pressable onPress={onPair} style={styles.primary} accessibilityRole="button">
          <Text style={styles.primaryText}>Pair with your PC</Text>
        </Pressable>
        <Pressable onPress={onHelp} style={styles.link2} accessibilityRole="button">
          <Text style={styles.linkText}>How does pairing work?</Text>
        </Pressable>
      </View>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) => {
  const tile = {
    borderRadius: 8
  };
  return StyleSheet.create({
    wrap: {
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: spacing.lg
    },
    wrapLandscape: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: spacing.xl,
      paddingTop: 0
    },
    copy: {
      alignItems: 'center',
      alignSelf: 'stretch',
      gap: spacing.md
    },
    copyLandscape: {
      flex: 1
    },
    illustration: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.lg
    },
    monitorColumn: { alignItems: 'center' },
    monitor: {
      width: MONITOR_WIDTH,
      height: MONITOR_HEIGHT,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      backgroundColor: colors.panel
    },
    monitorGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      columnGap: 10,
      rowGap: 8
    },
    standNeck: {
      width: 28,
      height: 6,
      backgroundColor: colors.outlineStrong
    },
    standBase: {
      width: 72,
      height: 5,
      borderRadius: 3,
      backgroundColor: colors.outlineStrong
    },
    phone: {
      width: PHONE_WIDTH,
      height: PHONE_HEIGHT,
      alignItems: 'center',
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      backgroundColor: colors.panel
    },
    notch: {
      width: 28,
      height: 4,
      borderRadius: 2,
      marginBottom: spacing.sm,
      backgroundColor: colors.outlineStrong
    },
    phoneGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      columnGap: 6,
      rowGap: 8
    },
    tile: {
      ...tile,
      backgroundColor: colors.accent
    },
    link: {
      height: LINK_SIZE,
      width: LINK_SIZE,
      borderRadius: LINK_SIZE / 2,
      zIndex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      backgroundColor: colors.bg
    },
    headline: {
      ...typography.display,
      fontFamily: fontFamily.bold,
      fontSize: 36,
      lineHeight: 42,
      textAlign: 'center',
      color: colors.textPrimary
    },
    body: {
      ...typography.body,
      fontSize: 16,
      lineHeight: 24,
      textAlign: 'center',
      color: colors.textSecondary,
      paddingHorizontal: spacing.md
    },
    chips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: spacing.xs
    },
    chip: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.glassStrong
    },
    chipText: {
      ...typography.label,
      color: colors.textSecondary
    },
    primary: {
      alignSelf: 'stretch',
      alignItems: 'center',
      paddingVertical: spacing.md,
      borderRadius: radius.pill,
      backgroundColor: colors.accent,
      marginTop: spacing.md
    },
    primaryText: {
      ...typography.subtitle,
      color: colors.onAccent
    },
    link2: {
      paddingVertical: spacing.xs
    },
    linkText: {
      ...typography.subtitle,
      color: colors.accentStrong
    }
  });
};
