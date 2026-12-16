import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet } from 'react-native';

const LINE_HEIGHT = 3;
const INSET_PX = 14;
const SWEEP_MS = 1800;

type Props = {
  size: number;
};

/** White line that sweeps through the scan window; static when motion is reduced. */
export const ScanLine = ({ size }: Props) => {
  const progress = useRef(new Animated.Value(0.5)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => active && setReduceMotion(enabled))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(0.5);
      return undefined;
    }
    const sweep = Animated.loop(
      Animated.sequence([
        Animated.timing(progress, {
          toValue: 1,
          duration: SWEEP_MS,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true
        }),
        Animated.timing(progress, {
          toValue: 0,
          duration: SWEEP_MS,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true
        })
      ])
    );
    sweep.start();
    return () => sweep.stop();
  }, [progress, reduceMotion]);

  const travel = size - INSET_PX * 2 - LINE_HEIGHT;
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [0, travel] });

  return (
    <Animated.View
      style={[
        styles.line,
        { left: INSET_PX, right: INSET_PX, top: INSET_PX, transform: [{ translateY }] }
      ]}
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
