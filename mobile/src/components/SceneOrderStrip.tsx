import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture
} from 'react-native-gesture-handler';
import type { LauncherItem } from '../types/launcher';
import { dragTargetIndex, fitsDragHint } from '../services/scenes';
import { STRIP_HINT_WIDTH_PX, stripHint, stripLabel } from '../services/placements';
import { Icon } from './Icon';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';
import { neuInsetStyle } from '../theme/shadow';

const STRIP_HEIGHT_PX = 64;
const DRAG_SCALE = 1.1;
const COMPACT_STRIP_HEIGHT_PX = 56;
const HINT_WIDTH_PX = STRIP_HINT_WIDTH_PX;
const ICON_SIZE_PX = 40;
const SEPARATOR_WIDTH_PX = 20;
const STRIDE_PX = ICON_SIZE_PX + SEPARATOR_WIDTH_PX;
const DRAG_HOLD_MS = 200;
/** A press shorter than the drag hold is a tap. */
const TAP_MAX_MS = DRAG_HOLD_MS;
const BADGE_SIZE_PX = 18;
const BADGE_OUTSET_PX = 5;
const BADGE_VERTICAL_ROOM_PX = BADGE_OUTSET_PX + 1;

/** The screen an app opens on, as the strip shows it. */
export type StripBadge = { number: number; missing: boolean };

type Props = {
  /** Picked tiles in the order they open. */
  picked: LauncherItem[];
  emptyHint: string;
  /** Shorter strip for small landscape screens. */
  compact?: boolean;
  onMove: (from: number, to: number) => void;
  /** The screen chosen for each app, by tile id. */
  badges?: ReadonlyMap<string, StripBadge>;
  /** Whether tapping an app may open the screen picker. */
  canPick?: boolean;
  onPick?: (item: LauncherItem) => void;
};

type StepProps = {
  item: LauncherItem;
  index: number;
  count: number;
  onMove: (from: number, to: number) => void;
  onDragActive: (active: boolean) => void;
  badge?: StripBadge;
  canPick: boolean;
  onPick?: (item: LauncherItem) => void;
};

const StripStep = ({
  item,
  index,
  count,
  onMove,
  onDragActive,
  badge,
  canPick,
  onPick
}: StepProps) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const offset = useSharedValue(0);
  const [dragging, setDragging] = useState(false);
  const scale = useSharedValue(1);
  const dragStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }, { scale: scale.value }]
  }));

  const pan = usePanGesture({
    runOnJS: true,
    enabled: count > 1,
    activateAfterLongPress: DRAG_HOLD_MS,
    onActivate: () => {
      setDragging(true);
      scale.value = DRAG_SCALE;
      onDragActive(true);
    },
    onUpdate: (event) => {
      offset.value = event.translationX;
    },
    onDeactivate: (event) => {
      // The system can cancel a drag (for example a call); then the icon stays where it was.
      if (event.canceled) return;
      onMove(index, dragTargetIndex(index, event.translationX, STRIDE_PX, count));
    },
    onFinalize: () => {
      offset.value = 0;
      scale.value = 1;
      setDragging(false);
      onDragActive(false);
    }
  });

  const tap = useTapGesture({
    runOnJS: true,
    enabled: canPick,
    maxDuration: TAP_MAX_MS,
    onActivate: () => onPick?.(item)
  });
  const gesture = useCompetingGestures(pan, tap);

  const actions = [
    ...(canPick ? [{ name: 'activate', label: 'Choose a screen' }] : []),
    ...(index > 0 ? [{ name: 'moveEarlier', label: 'Move earlier' }] : []),
    ...(index < count - 1 ? [{ name: 'moveLater', label: 'Move later' }] : [])
  ];

  return (
    <View style={styles.step}>
      {index > 0 ? (
        <View style={styles.separator}>
          <Ionicons name="chevron-forward" size={14} color={colors.textSecondary} />
        </View>
      ) : null}
      <GestureDetector gesture={gesture}>
        <Animated.View
          style={[styles.icon, { zIndex: dragging ? 10 : 0 }, dragStyle]}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={stripLabel(item.name, index, count, badge ? badge.number : null)}
          accessibilityActions={actions}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === 'activate') onPick?.(item);
            if (event.nativeEvent.actionName === 'moveEarlier') onMove(index, index - 1);
            if (event.nativeEvent.actionName === 'moveLater') onMove(index, index + 1);
          }}
        >
          <Icon icon={item.icon} size={ICON_SIZE_PX} />
          {badge ? (
            <View style={[styles.badge, badge.missing && styles.badgeMissing]}>
              <Text
                style={[styles.badgeText, badge.missing && styles.badgeTextMissing]}
                maxFontSizeMultiplier={1}
              >
                {badge.number}
              </Text>
            </View>
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
};

/** Inset strip showing the picked apps in opening order. Long press an icon and drag to reorder. */
export const SceneOrderStrip = ({
  picked,
  emptyHint,
  compact = false,
  onMove,
  badges,
  canPick = false,
  onPick
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [dragActive, setDragActive] = useState(false);
  const [stripWidth, setStripWidth] = useState(0);
  const showHint = fitsDragHint({
    stripWidth,
    count: picked.length,
    iconSize: ICON_SIZE_PX,
    separator: SEPARATOR_WIDTH_PX,
    edgePadding: spacing.md,
    hintWidth: HINT_WIDTH_PX
  });

  return (
    <View
      style={[styles.strip, compact && styles.stripCompact]}
      onLayout={(event: LayoutChangeEvent) => setStripWidth(event.nativeEvent.layout.width)}
    >
      {picked.length === 0 ? (
        <Text style={styles.empty}>{emptyHint}</Text>
      ) : (
        <>
          <ScrollView
            horizontal
            scrollEnabled={!dragActive}
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.row, showHint && styles.rowWithHint]}
          >
            {picked.map((item, index) => (
              <StripStep
                key={item.id}
                item={item}
                index={index}
                count={picked.length}
                onMove={onMove}
                onDragActive={setDragActive}
                badge={badges?.get(item.id)}
                canPick={canPick}
                onPick={onPick}
              />
            ))}
          </ScrollView>
          {showHint ? (
            <Text style={styles.dragHint} numberOfLines={2}>
              {stripHint(canPick, (badges?.size ?? 0) > 0)}
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    strip: {
      height: STRIP_HEIGHT_PX,
      borderRadius: radius.md,
      ...neuInsetStyle(colors),
      justifyContent: 'center',
      overflow: 'hidden'
    },
    stripCompact: { height: COMPACT_STRIP_HEIGHT_PX },
    row: {
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingVertical: BADGE_VERTICAL_ROOM_PX
    },
    rowWithHint: { paddingRight: HINT_WIDTH_PX + spacing.md },
    step: { flexDirection: 'row', alignItems: 'center' },
    separator: { width: SEPARATOR_WIDTH_PX, alignItems: 'center' },
    badge: {
      position: 'absolute',
      right: -BADGE_OUTSET_PX,
      bottom: -BADGE_OUTSET_PX,
      width: BADGE_SIZE_PX,
      height: BADGE_SIZE_PX,
      borderRadius: BADGE_SIZE_PX / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.textPrimary,
      borderWidth: 2,
      borderColor: colors.panel
    },
    badgeMissing: {
      backgroundColor: colors.panel,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: colors.danger
    },
    badgeText: { fontFamily: fontFamily.bold, fontSize: 10, color: colors.panel },
    badgeTextMissing: { color: colors.danger },
    icon: {
      width: ICON_SIZE_PX,
      height: ICON_SIZE_PX,
      alignItems: 'center',
      justifyContent: 'center'
    },
    empty: { ...typography.caption, color: colors.textSecondary, textAlign: 'center' },
    dragHint: {
      ...typography.caption,
      color: colors.textSecondary,
      position: 'absolute',
      right: spacing.md,
      textAlign: 'right'
    }
  });
