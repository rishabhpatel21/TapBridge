import React, { useMemo } from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { radius as radii } from '../theme/spacing';
import { neuHighlight, neuRaisedEdge, neuShade } from '../theme/shadow';

type Variant = 'raised' | 'inset';

type Props = {
  children?: React.ReactNode;
  variant?: Variant;
  /** Corner radius in dp. Defaults to the large card radius. */
  radius?: number;
  style?: StyleProp<ViewStyle>;
  /** Style for the outer layer, for example `flex: 1` inside a row. */
  containerStyle?: StyleProp<ViewStyle>;
};

/**
 * Soft UI surface. A raised surface is two stacked layers, because one view can only carry one
 * shadow: the outer layer casts the light edge, the inner one casts the dark edge. An inset
 * surface is flat with a darker well and a thin edge, since React Native has no inner shadow.
 */
export const NeuView = ({
  children,
  variant = 'raised',
  radius = radii.lg,
  style,
  containerStyle
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors, radius), [colors, radius]);
  if (variant === 'inset') {
    return <View style={[styles.inset, style]}>{children}</View>;
  }
  return (
    <View style={[styles.light, containerStyle]}>
      <View style={[styles.dark, style]}>{children}</View>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors'], radius: number) => ({
  light: {
    borderRadius: radius,
    backgroundColor: colors.panel,
    ...neuHighlight(colors)
  } as ViewStyle,
  dark: {
    borderRadius: radius,
    backgroundColor: colors.panel,
    ...neuRaisedEdge(colors),
    ...neuShade(colors)
  } as ViewStyle,
  inset: {
    borderRadius: radius,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderTopColor: colors.neuShade,
    borderLeftColor: colors.neuShade,
    borderBottomColor: colors.neuHighlight,
    borderRightColor: colors.neuHighlight
  } as ViewStyle
});
