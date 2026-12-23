import React, { useEffect } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming
} from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { BLINK_MS, BLINK_OPACITY_MIN, EASE_IN_OUT, allowsLoops } from '../theme/motion';

type Props = { style: StyleProp<ViewStyle> };

/** A small mark (the LIVE dot, the REC square) that fades slowly out and back in. Still when
 * the person asked for reduced motion. */
export const BlinkMark = ({ style }: Props) => {
  const reduceMotion = useReducedMotion();
  const phase = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(phase);
    if (!allowsLoops(reduceMotion)) {
      phase.value = 0;
      return undefined;
    }
    const leg = (to: number) =>
      withTiming(to, { duration: BLINK_MS / 2, easing: Easing.bezier(...EASE_IN_OUT) });
    phase.value = withRepeat(withSequence(leg(1), leg(0)), -1);
    return () => cancelAnimation(phase);
  }, [phase, reduceMotion]);

  const blink = useAnimatedStyle(() => ({
    opacity: 1 - (1 - BLINK_OPACITY_MIN) * phase.value
  }));
  return <Animated.View style={[style, blink]} />;
};
