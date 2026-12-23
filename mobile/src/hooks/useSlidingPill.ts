import { useCallback, useEffect, useRef } from 'react';
import { LayoutChangeEvent } from 'react-native';
import {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type WithTimingConfig
} from 'react-native-reanimated';
import { useReducedMotion } from './useReducedMotion';
import { pillTarget, type TabLayout } from '../services/slidingPill';
import { EASE_OUT, TAB_SWITCH_MS, motionDuration } from '../theme/motion';

/**
 * The accent pill behind the active option of a tab bar or switch. Give each option's container
 * `onLayout={onTabLayout(key)}`; the pill slides to the active one (it appears in place the first
 * time, and jumps under reduced motion). Render `<Animated.View style={[pillStyle, ...]} />`
 * behind the options, as an absolutely positioned child of the row that holds them.
 */
export const useSlidingPill = (activeKey: string | null) => {
  const reduceMotion = useReducedMotion();
  const layouts = useRef<Record<string, TabLayout>>({});
  const placed = useRef(false);
  const x = useSharedValue(0);
  const width = useSharedValue(0);
  const shown = useSharedValue(0);

  const apply = useCallback(() => {
    const target = pillTarget(layouts.current, activeKey);
    if (!target) {
      shown.value = 0;
      return;
    }
    if (!placed.current) {
      placed.current = true;
      x.value = target.x;
      width.value = target.width;
      shown.value = 1;
      return;
    }
    const config: WithTimingConfig = {
      duration: motionDuration(TAB_SWITCH_MS, reduceMotion),
      easing: Easing.bezier(...EASE_OUT)
    };
    x.value = withTiming(target.x, config);
    width.value = withTiming(target.width, config);
    shown.value = 1;
  }, [activeKey, reduceMotion, x, width, shown]);

  useEffect(apply, [apply]);

  const onTabLayout = useCallback(
    (key: string) => (event: LayoutChangeEvent) => {
      const { x: left, width: size } = event.nativeEvent.layout;
      layouts.current[key] = { x: left, width: size };
      if (key === activeKey) apply();
    },
    [activeKey, apply]
  );

  const pillStyle = useAnimatedStyle(() => ({
    opacity: shown.value,
    width: width.value,
    transform: [{ translateX: x.value }]
  }));

  return { onTabLayout, pillStyle };
};
