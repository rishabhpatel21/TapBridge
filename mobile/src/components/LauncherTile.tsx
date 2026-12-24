import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useEffect } from 'react';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming
} from 'react-native-reanimated';
import { useReducedMotion } from '../hooks/useReducedMotion';
import type { LaunchFeedback } from '../services/launchFeedback';
import {
  BADGE_IN_MS,
  BADGE_VISIBLE_MS,
  EASE_OUT,
  SHAKE_STEP_MS,
  TILE_PULSE_MS,
  TILE_PULSE_SCALE,
  motionDuration,
  shakeOffsets
} from '../theme/motion';
import { Icon } from './Icon';
import { LauncherItem } from '../types/launcher';
import { useTheme } from '../theme/ThemeContext';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { neuShade } from '../theme/shadow';
import { Ionicons } from '@expo/vector-icons';
import { LottieMoment } from './LottieMoment';
import { buildWebsiteIcon } from '../utils/website';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { scaled } from '../services/tileScale';

/** The tick or cross drawn inside the result badge, in dp. */
const RESULT_ART_PX = 22;

const TILE_RADIUS = 14; // px
const ICON_SIZE_PX = 24;
const ICON_WELL_PX = 40;
const LABEL_FONT_PX = 11;
const PRESS_RING_GAP = 4; // px between the tile edge and the ring
const PRESS_RING_WIDTH = 2; // px
const PRESS_RING_IN_MS = 120;
const PRESS_RING_OUT_MS = 240;

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = {
  item: LauncherItem;
  index: number;
  onPress: () => void;
  onLongPress: () => void;
  /** Edit mode: tiles show a remove badge and can be dragged. */
  editing?: boolean;
  onRemove?: () => void;
  /** The PC's answer to the last launch of this tile; shown as a badge, then cleared. */
  feedback?: LaunchFeedback | null;
  onFeedbackDone?: () => void;
};

export const LauncherTile = ({
  item,
  onPress,
  onLongPress,
  editing,
  onRemove,
  feedback = null,
  onFeedbackDone
}: Props) => {
  const scale = useSharedValue(1);
  const pulse = useSharedValue(1);
  const shakeX = useSharedValue(0);
  const badge = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  const ringOpacity = useSharedValue(0);
  const { colors } = useTheme();
  const { tileScale } = useScreenLayout();
  const styles = useMemo(() => createStyles(colors, tileScale), [colors, tileScale]);
  const displayIcon = useMemo(() => {
    if (item.kind !== 'website') return item.icon;
    if ('uri' in item.icon) return item.icon;
    if (
      item.icon.set === 'Ionicons' &&
      (item.icon.name === 'apps' || item.icon.name === 'globe-outline')
    ) {
      return buildWebsiteIcon(item.target) ?? item.icon;
    }
    return item.icon;
  }, [item]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }, { scale: scale.value * pulse.value }]
  }));
  const badgeStyle = useAnimatedStyle(() => ({
    opacity: badge.value,
    transform: [{ scale: 0.6 + 0.4 * badge.value }]
  }));

  // A short pulse when the tile is tapped to launch.
  const pulseOnTap = () => {
    const half = motionDuration(TILE_PULSE_MS, reduceMotion) / 2;
    pulse.value = withSequence(
      withTiming(TILE_PULSE_SCALE, { duration: half, easing: Easing.bezier(...EASE_OUT) }),
      withTiming(1, { duration: half })
    );
  };

  // The result badge: tick or cross, with a shake for a failure, gone after a moment.
  useEffect(() => {
    if (!feedback) {
      badge.value = 0;
      return undefined;
    }
    badge.value = withTiming(1, {
      duration: motionDuration(BADGE_IN_MS, reduceMotion),
      easing: Easing.bezier(...EASE_OUT)
    });
    const offsets = feedback === 'failed' ? shakeOffsets(reduceMotion) : [];
    if (offsets.length > 0) {
      shakeX.value = withSequence(
        ...offsets.map((to) => withTiming(to, { duration: SHAKE_STEP_MS }))
      );
    }
    const timer = setTimeout(() => onFeedbackDone?.(), BADGE_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [feedback, reduceMotion, badge, shakeX, onFeedbackDone]);

  const ringStyle = useAnimatedStyle(() => ({
    opacity: ringOpacity.value
  }));

  return (
    <AnimatedPressable
      onPress={() => {
        if (!editing) pulseOnTap();
        onPress();
      }}
      onLongPress={onLongPress}
      onPressIn={() => {
        scale.value = withTiming(0.96, { duration: 120 });
        ringOpacity.value = withTiming(1, { duration: PRESS_RING_IN_MS });
      }}
      onPressOut={() => {
        scale.value = withTiming(1, { duration: 180 });
        ringOpacity.value = withTiming(0, { duration: PRESS_RING_OUT_MS });
      }}
      android_ripple={{ color: 'rgba(255,255,255,0.12)', borderless: false }}
      style={[styles.tile, animatedStyle]}
    >
      <Animated.View pointerEvents="none" style={[styles.pressRing, ringStyle]} />
      <View style={styles.iconWrap}>
        <Icon icon={displayIcon} size={scaled(ICON_SIZE_PX, tileScale)} />
      </View>
      <Text numberOfLines={2} style={styles.label}>
        {item.name}
      </Text>
      {feedback ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.resultBadge,
            { backgroundColor: feedback === 'accepted' ? colors.success : colors.danger },
            badgeStyle
          ]}
          accessibilityLabel={feedback === 'accepted' ? 'Launched' : 'Launch failed'}
          accessibilityLiveRegion="polite"
        >
          <LottieMoment
            name={feedback === 'accepted' ? 'launch-success' : 'launch-failure'}
            size={RESULT_ART_PX}
            tints={{ accent: colors.onAccent, danger: colors.onDanger }}
            fallback={
              <Ionicons
                name={feedback === 'accepted' ? 'checkmark' : 'close'}
                size={14}
                color={feedback === 'accepted' ? colors.onAccent : colors.onDanger}
              />
            }
          />
        </Animated.View>
      ) : null}
      {editing && onRemove ? (
        <Pressable
          onPress={onRemove}
          hitSlop={8}
          style={styles.removeBadge}
          accessibilityRole="button"
          accessibilityLabel={`Remove ${item.name}`}
        >
          <Ionicons name="remove" size={14} color={colors.onAccent} />
        </Pressable>
      ) : null}
    </AnimatedPressable>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors'], tileScale: number) =>
  StyleSheet.create({
    tile: {
      flex: 1,
      borderRadius: TILE_RADIUS,
      backgroundColor: colors.panel,
      borderWidth: 1,
      borderColor: colors.neuHighlight,
      padding: spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuShade(colors)
    },
    // Single card-shaped selection ring that follows the tile's corner radius.
    pressRing: {
      position: 'absolute',
      top: -(PRESS_RING_GAP + PRESS_RING_WIDTH),
      left: -(PRESS_RING_GAP + PRESS_RING_WIDTH),
      right: -(PRESS_RING_GAP + PRESS_RING_WIDTH),
      bottom: -(PRESS_RING_GAP + PRESS_RING_WIDTH),
      borderRadius: TILE_RADIUS + PRESS_RING_GAP,
      borderWidth: PRESS_RING_WIDTH,
      borderColor: colors.accent
    },
    iconWrap: {
      height: scaled(ICON_WELL_PX, tileScale),
      width: scaled(ICON_WELL_PX, tileScale),
      borderRadius: scaled(12, tileScale),
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderColor: colors.neuShade,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.xs
    },
    label: {
      ...typography.caption,
      fontSize: scaled(LABEL_FONT_PX, tileScale),
      color: colors.textPrimary,
      textAlign: 'center'
    },
    resultBadge: {
      position: 'absolute',
      top: -6,
      right: -6,
      width: 22,
      height: 22,
      borderRadius: 11,
      alignItems: 'center',
      justifyContent: 'center'
    },
    removeBadge: {
      position: 'absolute',
      top: -6,
      left: -6,
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: colors.danger,
      alignItems: 'center',
      justifyContent: 'center'
    }
  });
