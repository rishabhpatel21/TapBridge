import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming
} from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { CONTROL_MS, EASE_OUT, motionDuration, playPauseProgress } from '../theme/motion';

type Props = {
  /** True while the pause glyph should show. */
  showsPause: boolean;
  size: number;
  color: string;
};

const TURN_DEGREES = 90;

/** Play and pause cross-fade with a small turn and scale, so the button morphs in place. */
export const PlayPauseMorph = ({ showsPause, size, color }: Props) => {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(playPauseProgress(showsPause));

  useEffect(() => {
    progress.value = withTiming(playPauseProgress(showsPause), {
      duration: motionDuration(CONTROL_MS, reduceMotion),
      easing: Easing.bezier(...EASE_OUT)
    });
  }, [showsPause, reduceMotion, progress]);

  const playStyle = useAnimatedStyle(() => ({
    opacity: 1 - progress.value,
    transform: [
      { rotate: `${interpolate(progress.value, [0, 1], [0, -TURN_DEGREES])}deg` },
      { scale: interpolate(progress.value, [0, 1], [1, 0.6]) }
    ]
  }));
  const pauseStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [
      { rotate: `${interpolate(progress.value, [0, 1], [TURN_DEGREES, 0])}deg` },
      { scale: interpolate(progress.value, [0, 1], [0.6, 1]) }
    ]
  }));

  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden>
      <Animated.View style={[StyleSheet.absoluteFill, styles.center, playStyle]}>
        <Ionicons name="play" size={size} color={color} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, styles.center, pauseStyle]}>
        <Ionicons name="pause" size={size} color={color} />
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({ center: { alignItems: 'center', justifyContent: 'center' } });
