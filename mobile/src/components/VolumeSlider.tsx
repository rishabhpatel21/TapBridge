import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { levelFromPosition, shouldSendVolume } from '../services/volumeSlider';

const TRACK_HEIGHT = 6;
const KNOB_SIZE = 24;
const KEYBOARD_STEP = 5;
const MIN_MEASURED_WIDTH = 1;

type Props = {
  /** Current level from the PC, 0 to 100. */
  value: number;
  disabled?: boolean;
  /** Called while dragging, at most once per send interval. */
  onChange: (level: number) => void;
  /** Called once with the final level when the finger lifts. */
  onCommit: (level: number) => void;
};

export const VolumeSlider = ({ value, disabled, onChange, onCommit }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const trackRef = useRef<React.ComponentRef<typeof View>>(null);
  const trackLeft = useRef(0);
  const trackWidth = useRef(1);
  const lastSentAt = useRef(0);
  const latest = useRef(value);
  const [dragLevel, setDragLevel] = useState<number | null>(null);

  const handlers = useRef({ onChange, onCommit });
  handlers.current = { onChange, onCommit };

  const moveTo = (pageX: number, final: boolean) => {
    // Until the track has been measured the position means nothing; sending it would set 0%.
    if (!(trackWidth.current > MIN_MEASURED_WIDTH)) return;
    const level = levelFromPosition(pageX - trackLeft.current, trackWidth.current);
    latest.current = level;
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
        onStartShouldSetPanResponder: () => !disabled,
        onMoveShouldSetPanResponder: () => !disabled,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          const pageX = event.nativeEvent.pageX;
          trackRef.current?.measureInWindow((x, _y, width) => {
            trackLeft.current = x;
            if (width > MIN_MEASURED_WIDTH) trackWidth.current = width;
            moveTo(pageX, false);
          });
        },
        onPanResponderMove: (event) => moveTo(event.nativeEvent.pageX, false),
        onPanResponderRelease: () => {
          setDragLevel(null);
          lastSentAt.current = 0;
          handlers.current.onCommit(latest.current);
        },
        onPanResponderTerminate: () => {
          setDragLevel(null);
          handlers.current.onCommit(latest.current);
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [disabled]
  );

  const shown = dragLevel ?? value;
  const ratio = Math.min(1, Math.max(0, shown / 100));

  const nudge = (delta: number) => {
    const next = Math.min(100, Math.max(0, Math.round(value + delta)));
    handlers.current.onCommit(next);
  };

  return (
    <View
      style={[styles.hitArea, disabled && styles.disabled]}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Volume"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(shown) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => {
        if (disabled) return;
        nudge(event.nativeEvent.actionName === 'increment' ? KEYBOARD_STEP : -KEYBOARD_STEP);
      }}
      {...responder.panHandlers}
    >
      <View
        ref={trackRef}
        style={styles.track}
        onLayout={(event) => {
          trackWidth.current = event.nativeEvent.layout.width;
        }}
      >
        <View style={[styles.fill, { width: `${ratio * 100}%` }]} />
        <View style={[styles.knob, { left: `${ratio * 100}%` }]} />
      </View>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    hitArea: { flex: 1, height: 44, justifyContent: 'center' },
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
    }
  });
