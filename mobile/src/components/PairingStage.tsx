import React, { useEffect, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { LottieMoment } from './LottieMoment';
import { useTheme } from '../theme/ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import type { PairingStageState } from '../services/pairingSteps';
import {
  COLLAPSE_MS,
  EASE_IN,
  EASE_IN_OUT,
  EASE_OUT,
  PULSE_MS,
  PULSE_OPACITY_FROM,
  PULSE_SCALE_TO,
  SHAKE_STEP_MS,
  allowsLoops,
  allowsShake,
  motionDuration,
  shakeOffsets,
  staggerDelay
} from '../theme/motion';

const DISC_SIZE = 96;
const DISC_ICON_SIZE = 36;
const APPROVAL_ART_SIZE = 72;
const COLLAPSED_SCALE = 0.35;
const POP_SCALE = 1.14;
const POP_MS = 180;

type RingProps = {
  size: number;
  index: number;
  state: PairingStageState;
  reduceMotion: boolean;
  borderColor: string;
};

/** One ring. It pulses (staggered) while working, collapses into the disc when approved. */
const Ring = ({ size, index, state, reduceMotion, borderColor }: RingProps) => {
  const pulse = useSharedValue(0);
  const collapse = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(pulse);
    if (state !== 'working' || !allowsLoops(reduceMotion)) {
      pulse.value = 0;
      return undefined;
    }
    const half = PULSE_MS / 2;
    const leg = (to: number) =>
      withTiming(to, { duration: half, easing: Easing.bezier(...EASE_IN_OUT) });
    pulse.value = withDelay(
      staggerDelay(index, reduceMotion),
      withRepeat(withSequence(leg(1), leg(0)), -1)
    );
    return () => cancelAnimation(pulse);
  }, [pulse, state, reduceMotion, index]);

  useEffect(() => {
    collapse.value = withTiming(state === 'approved' ? 1 : 0, {
      duration: motionDuration(COLLAPSE_MS, reduceMotion),
      easing: Easing.bezier(...EASE_IN)
    });
  }, [collapse, state, reduceMotion]);

  const style = useAnimatedStyle(() => {
    const pulseScale = 1 + (PULSE_SCALE_TO - 1) * pulse.value;
    const scale = pulseScale * (1 - (1 - COLLAPSED_SCALE) * collapse.value);
    const pulseOpacity = 1 - (1 - PULSE_OPACITY_FROM) * pulse.value;
    return { opacity: pulseOpacity * (1 - collapse.value), transform: [{ scale }] };
  });

  return (
    <Animated.View
      style={[
        styles.ring,
        { height: size, width: size, borderRadius: size / 2, borderColor },
        style
      ]}
    />
  );
};

type Props = {
  state: PairingStageState;
  ringSizes: number[];
  /** Icon shown on the disc while pairing is still going. */
  workingIcon: React.ComponentProps<typeof Ionicons>['name'];
};

/**
 * The rings and disc of the pairing screen. Working: rings pulse one after the other. Approved:
 * rings collapse into the disc, which pops and shows a check. Rejected: the stage shakes once and
 * the rings and disc take the danger colour. Under reduced motion nothing loops or shakes; the
 * state still shows through the icon and colours.
 */
export const PairingStage = ({ state, ringSizes, workingIcon }: Props) => {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const rejected = state === 'rejected';
  const approved = state === 'approved';
  const shakeX = useSharedValue(0);
  const pop = useSharedValue(1);

  useEffect(() => {
    const offsets = shakeOffsets(reduceMotion);
    if (!rejected || offsets.length === 0) {
      shakeX.value = 0;
      return;
    }
    shakeX.value = withSequence(
      ...offsets.map((to) => withTiming(to, { duration: SHAKE_STEP_MS }))
    );
  }, [rejected, reduceMotion, shakeX]);

  useEffect(() => {
    if (!approved || !allowsShake(reduceMotion)) {
      pop.value = 1;
      return;
    }
    pop.value = withSequence(
      withTiming(POP_SCALE, { duration: POP_MS, easing: Easing.bezier(...EASE_OUT) }),
      withTiming(1, { duration: POP_MS, easing: Easing.bezier(...EASE_IN_OUT) })
    );
  }, [approved, reduceMotion, pop]);

  const stageStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shakeX.value }] }));
  const discStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  const themed = useMemo(
    () => ({
      ring: rejected ? colors.danger : colors.outlineStrong,
      discBg: rejected ? colors.glassStrong : colors.accent,
      icon: rejected ? colors.danger : colors.onAccent
    }),
    [colors, rejected]
  );
  const icon = approved ? 'checkmark' : rejected ? 'close' : workingIcon;

  return (
    <Animated.View style={[styles.stage, stageStyle]}>
      {ringSizes.map((size, index) => (
        <Ring
          key={size}
          size={size}
          index={index}
          state={state}
          reduceMotion={reduceMotion}
          borderColor={themed.ring}
        />
      ))}
      <Animated.View
        style={[
          styles.disc,
          { backgroundColor: themed.discBg },
          rejected && { borderWidth: 1, borderColor: colors.danger },
          discStyle
        ]}
      >
        {approved ? (
          <LottieMoment
            name="approval-check"
            size={APPROVAL_ART_SIZE}
            tints={{ accent: colors.onAccent }}
            fallback={<Ionicons name={icon} size={DISC_ICON_SIZE} color={themed.icon} />}
          />
        ) : (
          <Ionicons name={icon} size={DISC_ICON_SIZE} color={themed.icon} />
        )}
      </Animated.View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  stage: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 1 },
  disc: {
    height: DISC_SIZE,
    width: DISC_SIZE,
    borderRadius: DISC_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center'
  }
});
