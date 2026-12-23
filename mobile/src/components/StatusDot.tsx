import React, { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming
} from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import {
  DOT_FADE_MS,
  DOT_PULSE_MS,
  DOT_PULSE_OPACITY_TO,
  DOT_PULSE_SCALE_TO,
  EASE_IN_OUT,
  EASE_OUT,
  allowsLoops,
  dotModeFor,
  motionDuration,
  type DotStatus
} from '../theme/motion';

const DOT_SIZE = 8;

type Props = { status: DotStatus; size?: number };

/**
 * The connection dot. While connecting it pulses (a halo grows and fades); connected it is solid
 * green; when the PC is lost its colour fades to red. Under reduced motion the colour still
 * changes but nothing pulses or fades.
 */
export const StatusDot = ({ status, size = DOT_SIZE }: Props) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const mode = dotModeFor(status);
  const target =
    mode === 'solid' ? colors.success : mode === 'pulse' ? colors.warning : colors.danger;
  const fromColor = useSharedValue(target);
  const toColor = useSharedValue(target);
  const fade = useSharedValue(1);
  const pulse = useSharedValue(0);
  const shown = useRef(target);

  useEffect(() => {
    if (shown.current === target) return;
    fromColor.value = shown.current;
    toColor.value = target;
    shown.current = target;
    fade.value = 0;
    fade.value = withTiming(1, {
      duration: motionDuration(DOT_FADE_MS, reduceMotion),
      easing: Easing.bezier(...EASE_OUT)
    });
  }, [target, reduceMotion, fromColor, toColor, fade]);

  useEffect(() => {
    cancelAnimation(pulse);
    if (mode !== 'pulse' || !allowsLoops(reduceMotion)) {
      pulse.value = 0;
      return undefined;
    }
    pulse.value = withRepeat(
      withSequence(
        withTiming(1, { duration: DOT_PULSE_MS, easing: Easing.bezier(...EASE_IN_OUT) }),
        withTiming(0, { duration: 0 })
      ),
      -1
    );
    return () => cancelAnimation(pulse);
  }, [mode, reduceMotion, pulse]);

  const dotStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(fade.value, [0, 1], [fromColor.value, toColor.value])
  }));
  const haloStyle = useAnimatedStyle(() => ({
    backgroundColor: toColor.value,
    opacity: pulse.value === 0 ? 0 : DOT_PULSE_OPACITY_TO * (1 - pulse.value),
    transform: [{ scale: 1 + (DOT_PULSE_SCALE_TO - 1) * pulse.value }]
  }));
  const box = { width: size, height: size, borderRadius: size / 2 };

  return (
    <View style={[styles.wrap, box]} accessible={false}>
      <Animated.View style={[styles.fill, box, haloStyle]} pointerEvents="none" />
      <Animated.View style={[styles.fill, box, dotStyle]} />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
  fill: { position: 'absolute' }
});
