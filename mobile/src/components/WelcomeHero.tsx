import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';

const REASSURANCES = ['No account', 'Stays on Wi-Fi', 'Encrypted'];
const PC_TILES = 6;
const PHONE_TILES = 6;

type Props = {
  onPair: () => void;
  onManual: () => void;
};

const Tiles = ({ count, size, tileStyle }: { count: number; size: number; tileStyle: object }) => (
  <>
    {Array.from({ length: count }, (_, index) => (
      <View key={index} style={[tileStyle, { width: size, height: size * 0.78 }]} />
    ))}
  </>
);

export const WelcomeHero = ({ onPair, onManual }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.wrap}>
      <View style={styles.illustration} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.monitor}>
          <View style={styles.tileGrid}>
            <Tiles count={PC_TILES} size={34} tileStyle={styles.tile} />
          </View>
        </View>
        <View style={styles.link}>
          <Ionicons name="flash" size={16} color={colors.accent} />
        </View>
        <View style={styles.phone}>
          <View style={styles.tileGrid}>
            <Tiles count={PHONE_TILES} size={26} tileStyle={styles.tile} />
          </View>
        </View>
      </View>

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
      <Pressable onPress={onManual} style={styles.link2}>
        <Text style={styles.linkText}>Pair manually instead</Text>
      </Pressable>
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
    illustration: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.lg
    },
    monitor: {
      width: 160,
      padding: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      backgroundColor: colors.panel
    },
    phone: {
      width: 92,
      padding: spacing.xs,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      backgroundColor: colors.panel
    },
    tileGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      justifyContent: 'center'
    },
    tile: {
      ...tile,
      backgroundColor: colors.accent
    },
    link: {
      height: 34,
      width: 34,
      borderRadius: 17,
      marginHorizontal: -10,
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
