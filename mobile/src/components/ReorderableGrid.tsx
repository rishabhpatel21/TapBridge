import React, { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming
} from 'react-native-reanimated';
import { FadeLift } from './FadeLift';
import { useReducedMotion } from '../hooks/useReducedMotion';
import {
  EASE_OUT,
  ITEM_IN_MS,
  ITEM_LIFT_PX,
  REFLOW_MS,
  itemStaggerDelay,
  motionDuration
} from '../theme/motion';
import {
  GridMetrics,
  gridHeight,
  gridMetrics,
  indexAtPoint,
  moveItem,
  slotPosition
} from '../services/gridLayout';

const DRAG_START_HOLD_MS = 150;
const DRAG_SCALE = 1.06;

type GridItem = { id: string };

type CellProps = {
  id: string;
  index: number;
  metrics: GridMetrics;
  editing: boolean;
  dragging: boolean;
  /** Wait before this tile fades in; only the first tiles of a first load wait. */
  introDelay: number;
  onDragStart: (id: string) => void;
  onDragMove: (id: string, centerX: number, centerY: number) => void;
  onDragEnd: (id: string) => void;
  children: ReactNode;
};

const GridCell = ({
  id,
  index,
  metrics,
  editing,
  dragging,
  introDelay,
  onDragStart,
  onDragMove,
  onDragEnd,
  children
}: CellProps) => {
  const reduceMotion = useReducedMotion();
  const start = slotPosition(index, metrics);
  const x = useSharedValue(start.x);
  const y = useSharedValue(start.y);
  const grabX = useRef(0);
  const grabY = useRef(0);

  // Slide to the slot whenever the order or the layout changes, except under the finger.
  useEffect(() => {
    if (dragging) return;
    const target = slotPosition(index, metrics);
    // Add, remove, move, rotation and split screen all land here: the tile slides to its new slot.
    const config = {
      duration: motionDuration(REFLOW_MS, reduceMotion),
      easing: Easing.bezier(...EASE_OUT)
    };
    x.value = withTiming(target.x, config);
    y.value = withTiming(target.y, config);
  }, [index, metrics, dragging, reduceMotion, x, y]);

  const pan = usePanGesture({
    enabled: editing,
    runOnJS: true,
    activateAfterLongPress: DRAG_START_HOLD_MS,
    onActivate: () => {
      grabX.current = x.value;
      grabY.current = y.value;
      onDragStart(id);
    },
    onUpdate: (event) => {
      x.value = grabX.current + event.translationX;
      y.value = grabY.current + event.translationY;
      onDragMove(id, x.value + metrics.cellWidth / 2, y.value + metrics.cellHeight / 2);
    },
    onFinalize: () => onDragEnd(id)
  });

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { scale: withTiming(dragging ? DRAG_SCALE : 1, { duration: 120 }) }
    ]
  }));

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[
          { position: 'absolute', left: 0, top: 0, width: metrics.cellWidth },
          { height: metrics.cellHeight, zIndex: dragging ? 10 : 0 },
          style
        ]}
      >
        <FadeLift
          style={{ flex: 1 }}
          delayMs={introDelay}
          durationMs={ITEM_IN_MS}
          lift={ITEM_LIFT_PX}
        >
          {children}
        </FadeLift>
      </Animated.View>
    </GestureDetector>
  );
};

type Props<T extends GridItem> = {
  items: T[];
  editing: boolean;
  renderItem: (item: T, index: number) => ReactNode;
  /** Called once with the new order when a drag ends. */
  onReorder: (items: T[]) => void;
  /** Columns to lay out; defaults to the portrait count. */
  columns?: number;
};

/** Grid (four columns by default) whose tiles can be dragged to new slots while `editing` is on. */
export function ReorderableGrid<T extends GridItem>({
  items,
  editing,
  renderItem,
  onReorder,
  columns
}: Props<T>) {
  const [width, setWidth] = useState(0);
  const [order, setOrder] = useState<T[]>(items);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const orderRef = useRef(order);
  orderRef.current = order;
  const metrics = React.useMemo(() => gridMetrics(width, columns), [width, columns]);
  const reduceMotion = useReducedMotion();
  // Tiles of the first load come in one after the other; tiles added later just fade in.
  const firstLoad = useRef(true);
  useEffect(() => {
    if (width > 0 && order.length > 0) firstLoad.current = false;
  }, [width, order.length]);

  useEffect(() => {
    if (draggingId === null) setOrder(items);
  }, [items, draggingId]);

  const handleLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);

  const handleDragMove = useCallback(
    (id: string, centerX: number, centerY: number) => {
      const current = orderRef.current;
      const from = current.findIndex((item) => item.id === id);
      const to = indexAtPoint({ x: centerX, y: centerY }, metrics, current.length);
      if (from < 0 || from === to) return;
      const next = moveItem(current, from, to);
      orderRef.current = next;
      setOrder(next);
    },
    [metrics]
  );

  const handleDragEnd = useCallback(
    (id: string) => {
      setDraggingId((active) => (active === id ? null : active));
      const changed = orderRef.current.some((item, index) => item.id !== items[index]?.id);
      if (changed) onReorder(orderRef.current);
    },
    [items, onReorder]
  );

  return (
    <View onLayout={handleLayout} style={{ height: gridHeight(order.length, metrics) }}>
      {width > 0
        ? order.map((item, index) => (
            <GridCell
              key={item.id}
              id={item.id}
              index={index}
              metrics={metrics}
              editing={editing}
              dragging={draggingId === item.id}
              introDelay={firstLoad.current ? itemStaggerDelay(index, reduceMotion) : 0}
              onDragStart={setDraggingId}
              onDragMove={handleDragMove}
              onDragEnd={handleDragEnd}
            >
              {renderItem(item, index)}
            </GridCell>
          ))
        : null}
    </View>
  );
}
