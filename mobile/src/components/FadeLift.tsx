import React, { useEffect } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming
} from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { EASE_OUT, LIST_IN_MS, LIST_LIFT_PX, motionDuration } from '../theme/motion';

type Props = {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Wait before starting, e.g. `itemStaggerDelay(index, reduceMotion)`. Read once, on mount. */
  delayMs?: number;
  durationMs?: number;
  /** How far below its place the content starts, in dp. Negative starts above. */
  lift?: number;
};

/**
 * Fades its content in and lifts it into place once, when it mounts. Under reduced motion it
 * is simply there. The delay is read when the component mounts.
 */
export const FadeLift = ({
  children,
  style,
  delayMs = 0,
  durationMs = LIST_IN_MS,
  lift = LIST_LIFT_PX
}: Props) => {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(reduceMotion ? 1 : 0);

  useEffect(() => {
    progress.value = withDelay(
      reduceMotion ? 0 : delayMs,
      withTiming(1, {
        duration: motionDuration(durationMs, reduceMotion),
        easing: Easing.bezier(...EASE_OUT)
      })
    );
    // Runs once: later changes to the delay must not replay the entrance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: lift * (1 - progress.value) }]
  }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
};
