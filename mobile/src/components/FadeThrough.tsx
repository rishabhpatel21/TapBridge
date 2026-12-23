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
import { EASE_IN, EASE_OUT, EXIT_MS, ENTER_MS, motionDuration } from '../theme/motion';

type Props = {
  /** Content changes with this key: the old content fades out, then the new one fades in. */
  contentKey: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
};

/**
 * A fade-through swap: when `contentKey` changes the old content fades out completely before the
 * new content fades in, so the two never overlap. While the key stays the same, new children
 * show at once. With reduced motion the swap is immediate.
 */
export const FadeThrough = ({ contentKey, style, children }: Props) => {
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(1);
  const [shownKey, setShownKey] = useState(contentKey);
  // The content of the key on screen, kept while it fades out after the caller moved on.
  const frozen = useRef(children);
  if (shownKey === contentKey) frozen.current = children;

  useEffect(() => {
    if (shownKey === contentKey) return;
    opacity.value = withTiming(
      0,
      { duration: motionDuration(EXIT_MS / 2, reduceMotion), easing: Easing.bezier(...EASE_IN) },
      (finished) => {
        if (finished) scheduleOnRN(setShownKey, contentKey);
      }
    );
  }, [contentKey, shownKey, reduceMotion, opacity]);

  useEffect(() => {
    if (shownKey !== contentKey) return;
    opacity.value = withTiming(1, {
      duration: motionDuration(ENTER_MS, reduceMotion),
      easing: Easing.bezier(...EASE_OUT)
    });
  }, [shownKey, contentKey, reduceMotion, opacity]);

  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <Animated.View style={[style, animated]}>
      {shownKey === contentKey ? children : frozen.current}
    </Animated.View>
  );
};
