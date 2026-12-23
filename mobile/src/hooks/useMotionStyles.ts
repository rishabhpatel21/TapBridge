import { useEffect } from 'react';
import {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming
} from 'react-native-reanimated';
import { useReducedMotion } from './useReducedMotion';
import {
  EASE_IN_OUT,
  EASE_OUT,
  LOGO_IN_MS,
  LOGO_SCALE_FROM,
  SHIMMER_MS,
  SHIMMER_OPACITY_MIN,
  allowsLoops,
  motionDuration
} from '../theme/motion';

/** Animated style that fades and scales a logo or disc in once when it mounts. */
export const useLogoEntrance = () => {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(1, {
      duration: motionDuration(LOGO_IN_MS, reduceMotion),
      easing: Easing.bezier(...EASE_OUT)
    });
  }, [progress, reduceMotion]);

  return useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: LOGO_SCALE_FROM + (1 - LOGO_SCALE_FROM) * progress.value }]
  }));
};

/**
 * Animated style for loading placeholders: opacity eases between full and SHIMMER_OPACITY_MIN
 * for as long as the component using it is mounted. It stays at full opacity under reduced
 * motion, and stops when the placeholder unmounts because the content has loaded.
 */
export const useShimmer = () => {
  const reduceMotion = useReducedMotion();
  const phase = useSharedValue(0);

  useEffect(() => {
    if (!allowsLoops(reduceMotion)) {
      cancelAnimation(phase);
      phase.value = 0;
      return undefined;
    }
    const leg = (to: number) =>
      withTiming(to, { duration: SHIMMER_MS / 2, easing: Easing.bezier(...EASE_IN_OUT) });
    phase.value = withRepeat(withSequence(leg(1), leg(0)), -1);
    return () => cancelAnimation(phase);
  }, [phase, reduceMotion]);

  return useAnimatedStyle(() => ({ opacity: 1 - (1 - SHIMMER_OPACITY_MIN) * phase.value }));
};
