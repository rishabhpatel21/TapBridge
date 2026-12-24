import React, { useEffect } from 'react';
import { StyleProp, TextStyle } from 'react-native';
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming
} from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { EASE_OUT, TAB_SWITCH_MS, motionDuration, toggleTarget } from '../theme/motion';

type Props = {
  active: boolean;
  /** Colour of the label when its option is not selected, and when it is. */
  inactiveColor: string;
  activeColor: string;
  style?: StyleProp<TextStyle>;
  children: React.ReactNode;
};

/** A tab or switch label whose colour cross-fades when its option is selected or let go. */
export const TabLabel = ({ active, inactiveColor, activeColor, style, children }: Props) => {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(toggleTarget(active));

  useEffect(() => {
    progress.value = withTiming(toggleTarget(active), {
      duration: motionDuration(TAB_SWITCH_MS, reduceMotion),
      easing: Easing.bezier(...EASE_OUT)
    });
  }, [active, reduceMotion, progress]);

  const colorStyle = useAnimatedStyle(() => ({
    color: interpolateColor(progress.value, [0, 1], [inactiveColor, activeColor])
  }));
  return <Animated.Text style={[style, colorStyle]}>{children}</Animated.Text>;
};
