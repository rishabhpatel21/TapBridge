import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming
} from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { EASE_IN_OUT, allowsLoops } from '../theme/motion';

const LINE_HEIGHT = 3;
const INSET_PX = 14;
const SWEEP_MS = 1800;
const REST_POSITION = 0.5;

type Props = {
  size: number;
};

/** White line that sweeps through the scan window; static when motion is reduced. */
export const ScanLine = ({ size }: Props) => {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(REST_POSITION);

  useEffect(() => {
    if (!allowsLoops(reduceMotion)) {
      cancelAnimation(progress);
      progress.value = REST_POSITION;
      return undefined;
    }
    // From the middle to the bottom, then up and down for as long as the screen is open.
    const sweep = (to: number) =>
      withTiming(to, { duration: SWEEP_MS, easing: Easing.bezier(...EASE_IN_OUT) });
    progress.value = withSequence(sweep(1), withRepeat(withSequence(sweep(0), sweep(1)), -1));
    return () => cancelAnimation(progress);
  }, [progress, reduceMotion]);

  const travel = size - INSET_PX * 2 - LINE_HEIGHT;
  const lineStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(progress.value, [0, 1], [0, travel]) }]
  }));

  return (
    <Animated.View
      style={[styles.line, { left: INSET_PX, right: INSET_PX, top: INSET_PX }, lineStyle]}
    />
  );
};

const styles = StyleSheet.create({
  line: {
    position: 'absolute',
    height: LINE_HEIGHT,
    borderRadius: LINE_HEIGHT / 2,
    backgroundColor: '#ffffff',
    shadowColor: '#000000',
    shadowOpacity: 0.55,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 4
  }
});
