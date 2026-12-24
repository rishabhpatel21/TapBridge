import React, { useEffect, useRef, useState } from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useReducedMotion } from '../hooks/useReducedMotion';
import {
  EASE_IN,
  EASE_OUT,
  EXIT_MS,
  LIST_IN_MS,
  LIST_LIFT_PX,
  motionDuration
} from '../theme/motion';

type Props = {
  visible: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
};

/** A banner that slides down into place when `visible` turns on and slides up and fades when it
 * turns off. It stays mounted until it has left. */
export const SlideBanner = ({ visible, style, children }: Props) => {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const [mounted, setMounted] = useState(visible);
  // Keep the last content while the banner leaves, because the caller has already dropped it.
  const lastContent = useRef(children);
  if (visible) lastContent.current = children;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.value = withTiming(1, {
        duration: motionDuration(LIST_IN_MS, reduceMotion),
        easing: Easing.bezier(...EASE_OUT)
      });
      return;
    }
    progress.value = withTiming(
      0,
      { duration: motionDuration(EXIT_MS, reduceMotion), easing: Easing.bezier(...EASE_IN) },
      (finished) => {
        if (finished) scheduleOnRN(setMounted, false);
      }
    );
  }, [visible, reduceMotion, progress]);

  const animated = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: -LIST_LIFT_PX * (1 - progress.value) }]
  }));
  if (!mounted) return null;
  return (
    <Animated.View style={[style, animated]}>
      {visible ? children : lastContent.current}
    </Animated.View>
  );
};
