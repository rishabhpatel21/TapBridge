import React, { useMemo, useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import type { LauncherItem } from '../types/launcher';
import { dragTargetIndex } from '../services/scenes';
import { Icon } from './Icon';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { neuInsetStyle } from '../theme/shadow';

const STRIP_HEIGHT_PX = 64;
const ICON_SIZE_PX = 40;
const SEPARATOR_WIDTH_PX = 20;
const STRIDE_PX = ICON_SIZE_PX + SEPARATOR_WIDTH_PX;
const DRAG_HOLD_MS = 200;

type Props = {
  /** Picked tiles in the order they open. */
  picked: LauncherItem[];
  emptyHint: string;
  onMove: (from: number, to: number) => void;
};

type StepProps = {
  item: LauncherItem;
  index: number;
  count: number;
  onMove: (from: number, to: number) => void;
  onDragActive: (active: boolean) => void;
};

const StripStep = ({ item, index, count, onMove, onDragActive }: StepProps) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const offset = useRef(new Animated.Value(0)).current;
  const [dragging, setDragging] = useState(false);

  const pan = usePanGesture({
    runOnJS: true,
    enabled: count > 1,
    activateAfterLongPress: DRAG_HOLD_MS,
    onActivate: () => {
      setDragging(true);
      onDragActive(true);
    },
    onUpdate: (event) => offset.setValue(event.translationX),
    onDeactivate: (event) => {
      onMove(index, dragTargetIndex(index, event.translationX, STRIDE_PX, count));
    },
    onFinalize: () => {
      offset.setValue(0);
      setDragging(false);
      onDragActive(false);
    }
  });

  const actions = [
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
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[
            styles.icon,
            {
              zIndex: dragging ? 10 : 0,
              transform: [{ translateX: offset }, { scale: dragging ? 1.1 : 1 }]
            }
          ]}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`${item.name}, step ${index + 1} of ${count}`}
          accessibilityActions={actions}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === 'moveEarlier') onMove(index, index - 1);
            if (event.nativeEvent.actionName === 'moveLater') onMove(index, index + 1);
          }}
        >
          <Icon icon={item.icon} size={ICON_SIZE_PX} />
        </Animated.View>
      </GestureDetector>
    </View>
  );
};

/** Inset strip showing the picked apps in opening order. Long press an icon and drag to reorder. */
export const SceneOrderStrip = ({ picked, emptyHint, onMove }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [dragActive, setDragActive] = useState(false);

  return (
    <View style={styles.strip}>
      {picked.length === 0 ? (
        <Text style={styles.empty}>{emptyHint}</Text>
      ) : (
        <>
          <ScrollView
            horizontal
            scrollEnabled={!dragActive}
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.row}
          >
            {picked.map((item, index) => (
              <StripStep
                key={item.id}
                item={item}
                index={index}
                count={picked.length}
                onMove={onMove}
                onDragActive={setDragActive}
              />
            ))}
          </ScrollView>
          {picked.length > 1 ? <Text style={styles.dragHint}>Drag to reorder</Text> : null}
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
    row: { alignItems: 'center', paddingHorizontal: spacing.md, paddingRight: 96 },
    step: { flexDirection: 'row', alignItems: 'center' },
    separator: { width: SEPARATOR_WIDTH_PX, alignItems: 'center' },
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
      right: spacing.md
    }
  });
