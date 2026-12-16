import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { softShadow } from '../theme/shadow';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export type BottomBarAction = {
  key: string;
  label: string;
  icon: IconName;
  onPress: () => void;
  active?: boolean;
};

type Props = {
  actions: BottomBarAction[];
};

const ICON_SIZE = 22;

export const BottomBar = ({ actions }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      <View style={styles.bar}>
        {actions.map((action) => (
          <Pressable
            key={action.key}
            onPress={action.onPress}
            accessibilityRole="button"
            accessibilityLabel={action.label}
            accessibilityState={{ selected: !!action.active }}
            style={[styles.item, action.active && styles.itemActive]}
          >
            <Ionicons
              name={action.icon}
              size={ICON_SIZE}
              color={action.active ? colors.textPrimary : colors.textSecondary}
            />
          </Pressable>
        ))}
      </View>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    wrap: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: spacing.md,
      alignItems: 'center'
    },
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      padding: spacing.xxs,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      backgroundColor: colors.panel,
      ...softShadow
    },
    item: {
      height: 48,
      width: 64,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center'
    },
    itemActive: {
      backgroundColor: colors.glassStrong
    }
  });
