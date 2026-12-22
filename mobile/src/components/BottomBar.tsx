import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { NeuView } from './NeuView';
import { NAV_RAIL_WIDTH } from '../services/screenLayout';
import { useScreenLayout } from '../hooks/useScreenLayout';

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
  const { landscape, insetRight } = useScreenLayout();

  return (
    <View
      style={landscape ? [styles.rail, { right: spacing.md + insetRight }] : styles.wrap}
      pointerEvents="box-none"
    >
      <NeuView radius={radius.pill} style={[styles.bar, landscape && styles.barVertical]}>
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
      </NeuView>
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
    rail: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      width: NAV_RAIL_WIDTH - spacing.md,
      justifyContent: 'center',
      alignItems: 'center'
    },
    barVertical: {
      flexDirection: 'column'
    },
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      padding: spacing.xxs,
      borderRadius: radius.pill
    },
    item: {
      height: 48,
      width: 64,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center'
    },
    itemActive: {
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderTopColor: colors.neuShade,
      borderLeftColor: colors.neuShade,
      borderBottomColor: colors.neuHighlight,
      borderRightColor: colors.neuHighlight
    }
  });
