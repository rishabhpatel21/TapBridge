import React, { useEffect, useMemo, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming
} from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeContext';
import { radius } from '../theme/spacing';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { EASE_IN_OUT, allowsLoops } from '../theme/motion';

const BAR_HEIGHT_PX = 4;
const SEGMENT_RATIO = 0.35;
const SWEEP_MS = 1400;
/** Width of the resting segment under reduced motion, as a share of the track. */
const STATIC_RATIO = 0.5;

/**
 * "Working on it" bar for connecting screens: a segment sweeps along the track. Under reduced
 * motion it is a still segment, so the bar still reads as in progress without moving.
 */
export const IndeterminateBar = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const reduceMotion = useReducedMotion();
  const [trackWidth, setTrackWidth] = useState(0);
  const sweep = useSharedValue(0);
  const looping = allowsLoops(reduceMotion);

  useEffect(() => {
    cancelAnimation(sweep);
    if (!looping) {
      sweep.value = 0;
      return undefined;
    }
    sweep.value = 0;
    sweep.value = withRepeat(
      withTiming(1, { duration: SWEEP_MS, easing: Easing.bezier(...EASE_IN_OUT) }),
      -1
    );
    return () => cancelAnimation(sweep);
  }, [sweep, looping]);

  const segmentWidth = trackWidth * (looping ? SEGMENT_RATIO : STATIC_RATIO);
  const segmentStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: looping ? -segmentWidth + sweep.value * (trackWidth + segmentWidth) : 0 }
    ]
  }));

  return (
    <View
      style={styles.track}
      onLayout={(event: LayoutChangeEvent) => setTrackWidth(event.nativeEvent.layout.width)}
      accessibilityRole="progressbar"
      accessibilityLabel="Connecting"
    >
      <Animated.View style={[styles.segment, { width: segmentWidth }, segmentStyle]} />
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    track: {
      alignSelf: 'center',
      width: '60%',
      maxWidth: 240,
      height: BAR_HEIGHT_PX,
      borderRadius: radius.pill,
      overflow: 'hidden',
      backgroundColor: colors.glassStrong
    },
    segment: { height: BAR_HEIGHT_PX, borderRadius: radius.pill, backgroundColor: colors.accent }
  });
