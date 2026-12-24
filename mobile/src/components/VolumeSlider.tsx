import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { CONTROL_MS, motionDuration, thumbScaleFor } from '../theme/motion';
import { useTheme } from '../theme/ThemeContext';
import { neuInsetEdge, neuShade } from '../theme/shadow';
import {
  type DragGesture,
  gesturePageX,
  isHorizontalDrag,
  levelFromPosition,
  markMeasured,
  moveGesture,
  shouldSendVolume,
  startGesture
} from '../services/volumeSlider';

const TRACK_HEIGHT = 6;
const KNOB_SIZE = 24;
const KEYBOARD_STEP = 5;
const MIN_MEASURED_WIDTH = 1;
const DEFAULT_MAX = 100;
const MIXER_TRACK_HEIGHT = 8;
const MIXER_KNOB_SIZE = 20;
const MIXER_HIT_HEIGHT = 28;
/** Extends the mixer's touch area to 44dp without making its row taller. */
const MIXER_HIT_SLOP = { top: 8, bottom: 8, left: 0, right: 0 };

type Props = {
  /** Current level from the PC, 0 to `max`. */
  value: number;
  /** The top of the scale. 100 for the Media volume; the mixer uses a finer scale. */
  max?: number;
  disabled?: boolean;
  /** `mixer` is the OBS audio slider: an inset track with an accent knob. */
  variant?: 'media' | 'mixer';
  /** `muted` draws a mixer slider in the secondary colour, for an input that is muted. */
  tone?: 'accent' | 'muted';
  /** Called while dragging, at most once per send interval. */
  onChange: (level: number) => void;
  /** Called once with the final level when the finger lifts. */
  onCommit: (level: number) => void;
  label?: string;
  /** What a screen reader says for the value. Without it, the level out of `max` is read. */
  valueText?: string;
  /** A screen reader step. Without it, the level moves by 5 out of 100. */
  onStep?: (direction: 1 | -1) => void;
};

export const VolumeSlider = ({
  value,
  max = DEFAULT_MAX,
  disabled,
  variant = 'media',
  tone = 'accent',
  onChange,
  onCommit,
  label = 'Volume',
  valueText,
  onStep
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const mixer = variant === 'mixer';
  const trackRef = useRef<React.ComponentRef<typeof View>>(null);
  const trackLeft = useRef(0);
  const trackWidth = useRef(1);
  const lastSentAt = useRef(0);
  /** The touch in progress, or null. Each gesture measures the track for itself. */
  const gesture = useRef<DragGesture | null>(null);
  const gestureCount = useRef(0);
  /** Set once a touch has been placed on the measured track; a release before that sends nothing. */
  const placed = useRef(false);
  const latest = useRef(value);
  const [dragLevel, setDragLevel] = useState<number | null>(null);

  const handlers = useRef({ onChange, onCommit });
  handlers.current = { onChange, onCommit };
  const scale = useRef(max);
  scale.current = max;

  const moveTo = (pageX: number, final: boolean) => {
    // Until the track has been measured the position means nothing; sending it would set 0%.
    if (!(trackWidth.current > MIN_MEASURED_WIDTH)) return;
    const level = levelFromPosition(pageX - trackLeft.current, trackWidth.current, scale.current);
    latest.current = level;
    placed.current = true;
    setDragLevel(level);
    const now = Date.now();
    if (!final && shouldSendVolume(now, lastSentAt.current)) {
      lastSentAt.current = now;
      handlers.current.onChange(level);
    }
  };

  const responder = useMemo(
    () =>
      PanResponder.create({
        // The mixer sits in a scrolling list, so it waits for a clearly sideways drag and a plain
        // tap or an upward swipe never changes a level. The Media slider takes the touch at once.
        onStartShouldSetPanResponder: () => !disabled && !mixer,
        onMoveShouldSetPanResponder: (_event, state) =>
          !disabled && (!mixer || isHorizontalDrag(state.dx, state.dy)),
        // Once taken, neither the list nor anything else may take the gesture back.
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (event) => {
          gestureCount.current += 1;
          const id = gestureCount.current;
          gesture.current = startGesture(id, event.nativeEvent.pageX);
          trackRef.current?.measureInWindow((x, _y, width) => {
            const current = gesture.current;
            // Answers of an earlier gesture, or of one that already ended, are ignored.
            if (!current || current.id !== id) return;
            trackLeft.current = x;
            if (width > MIN_MEASURED_WIDTH) trackWidth.current = width;
            gesture.current = markMeasured(current);
            moveTo(current.pageX, false);
          });
        },
        onPanResponderMove: (event) => {
          const current = gesture.current;
          if (!current) return;
          gesture.current = moveGesture(current, event.nativeEvent.pageX);
          // Until this gesture's measurement has answered, a move would use a guessed position.
          const pageX = gesturePageX(gesture.current);
          if (pageX !== null) moveTo(pageX, false);
        },
        onPanResponderRelease: () => {
          gesture.current = null;
          setDragLevel(null);
          lastSentAt.current = 0;
          if (placed.current) handlers.current.onCommit(latest.current);
          placed.current = false;
        },
        onPanResponderTerminate: () => {
          gesture.current = null;
          setDragLevel(null);
          if (placed.current) handlers.current.onCommit(latest.current);
          placed.current = false;
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [disabled, mixer]
  );

  const reduceMotion = useReducedMotion();
  const thumbScale = useSharedValue(1);
  const dragging = dragLevel !== null;
  useEffect(() => {
    thumbScale.value = withTiming(thumbScaleFor(dragging), {
      duration: motionDuration(CONTROL_MS, reduceMotion)
    });
  }, [dragging, reduceMotion, thumbScale]);
  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ scale: thumbScale.value }] }));

  const shown = dragLevel ?? value;
  const ratio = Math.min(1, Math.max(0, shown / max));

  const nudge = (delta: number) => {
    const next = Math.min(max, Math.max(0, Math.round(value + delta)));
    handlers.current.onCommit(next);
  };

  const track = (
    <View
      ref={trackRef}
      style={mixer ? styles.mixerTrack : styles.track}
      onLayout={(event) => {
        trackWidth.current = event.nativeEvent.layout.width;
      }}
    >
      <View
        style={[
          mixer ? styles.mixerFill : styles.fill,
          mixer && tone === 'muted' && styles.mixerMuted,
          { width: `${ratio * 100}%` }
        ]}
      />
      {mixer ? null : (
        <Animated.View style={[styles.knob, { left: `${ratio * 100}%` }, thumbStyle]} />
      )}
    </View>
  );

  return (
    <View
      style={[mixer ? styles.mixerHitArea : styles.hitArea, disabled && styles.disabled]}
      hitSlop={mixer ? MIXER_HIT_SLOP : undefined}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={
        valueText !== undefined ? { text: valueText } : { min: 0, max, now: Math.round(shown) }
      }
      accessibilityState={{ disabled: disabled === true }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        if (disabled) return;
        const direction = event.nativeEvent.actionName === 'increment' ? 1 : -1;
        if (onStep) onStep(direction);
        else nudge(direction * KEYBOARD_STEP * (max / DEFAULT_MAX));
      }}
      {...responder.panHandlers}
    >
      {mixer ? (
        <View style={styles.mixerBody}>
          {track}
          <Animated.View
            style={[
              styles.mixerKnob,
              tone === 'muted' && styles.mixerMuted,
              { left: `${ratio * 100}%` },
              thumbStyle
            ]}
          />
        </View>
      ) : (
        track
      )}
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    hitArea: { flex: 1, height: 44, justifyContent: 'center' },
    mixerHitArea: { alignSelf: 'stretch', height: MIXER_HIT_HEIGHT, justifyContent: 'center' },
    disabled: { opacity: 0.45 },
    track: {
      height: TRACK_HEIGHT,
      borderRadius: TRACK_HEIGHT / 2,
      backgroundColor: colors.glassStrong
    },
    fill: {
      height: TRACK_HEIGHT,
      borderRadius: TRACK_HEIGHT / 2,
      backgroundColor: colors.accent
    },
    knob: {
      position: 'absolute',
      top: -(KNOB_SIZE - TRACK_HEIGHT) / 2,
      marginLeft: -KNOB_SIZE / 2,
      height: KNOB_SIZE,
      width: KNOB_SIZE,
      borderRadius: KNOB_SIZE / 2,
      backgroundColor: '#ffffff',
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      shadowColor: '#000000',
      shadowOpacity: 0.3,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 1 },
      elevation: 3
    },
    // The knob overhangs the ends of the track by half its width, so the body keeps that room.
    mixerBody: { marginHorizontal: MIXER_KNOB_SIZE / 2, height: MIXER_TRACK_HEIGHT },
    mixerTrack: {
      height: MIXER_TRACK_HEIGHT,
      borderRadius: MIXER_TRACK_HEIGHT / 2,
      overflow: 'hidden',
      backgroundColor: colors.bg,
      ...neuInsetEdge(colors)
    },
    mixerFill: { height: '100%', backgroundColor: colors.accent },
    mixerMuted: { backgroundColor: colors.textSecondary },
    mixerKnob: {
      position: 'absolute',
      top: -(MIXER_KNOB_SIZE - MIXER_TRACK_HEIGHT) / 2,
      marginLeft: -MIXER_KNOB_SIZE / 2,
      height: MIXER_KNOB_SIZE,
      width: MIXER_KNOB_SIZE,
      borderRadius: MIXER_KNOB_SIZE / 2,
      backgroundColor: colors.accent,
      ...neuShade(colors)
    }
  });
