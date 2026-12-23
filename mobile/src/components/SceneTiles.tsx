import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { LauncherItem } from '../types/launcher';
import { Scene, sceneIconItems } from '../services/scenes';
import { Icon } from './Icon';
import { GRID_COLUMNS, gridMetrics } from '../services/gridLayout';
import { useTheme } from '../theme/ThemeContext';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { neuInsetStyle, neuShade } from '../theme/shadow';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { scaled } from '../services/tileScale';

const TILE_RADIUS = 14; // px

type Props = {
  scenes: Scene[];
  /** All tiles, used to draw each scene's icon preview. */
  items: LauncherItem[];
  busySceneId: string | null;
  columns?: number;
  /** Centres the row, for tabs that have no app grid above to line up with. */
  centered?: boolean;
  onRun: (scene: Scene) => void;
  /** Long press: opens the scene editor. */
  onEdit: (scene: Scene) => void;
  onNew: () => void;
};

/**
 * Scenes drawn as tiles under the app grid: up to four of the scene's app icons in a 2 x 2 box
 * (a layers icon when none of its tiles exist any more) with a tile-count badge, plus "New scene".
 */
export const SceneTiles = ({
  scenes,
  items,
  busySceneId,
  columns = GRID_COLUMNS,
  centered = false,
  onRun,
  onEdit,
  onNew
}: Props) => {
  const { colors } = useTheme();
  const { tileScale } = useScreenLayout();
  const styles = useMemo(() => createStyles(colors, tileScale), [colors, tileScale]);
  const [width, setWidth] = useState(0);
  const metrics = useMemo(() => gridMetrics(width, columns), [width, columns]);
  const cell = { width: metrics.cellWidth, height: metrics.cellHeight };

  return (
    <View
      style={[styles.wrap, centered && styles.centered, { gap: metrics.gap }]}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
    >
      {width > 0
        ? scenes.map((scene) => (
            <Pressable
              key={scene.id}
              onPress={() => onRun(scene)}
              onLongPress={() => onEdit(scene)}
              disabled={busySceneId !== null}
              style={[styles.tile, cell, busySceneId === scene.id && styles.busy]}
              accessibilityRole="button"
              accessibilityLabel={`Run scene ${scene.name}, ${scene.itemIds.length} tiles`}
              accessibilityHint="Long press to edit"
            >
              <View style={styles.iconWrap}>
                <SceneIconPreview
                  scene={scene}
                  items={items}
                  fallbackColor={colors.accent}
                  scale={tileScale}
                />
              </View>
              <Text numberOfLines={2} style={styles.label}>
                {scene.name}
              </Text>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{scene.itemIds.length}</Text>
              </View>
            </Pressable>
          ))
        : null}
      {width > 0 ? (
        <Pressable
          onPress={onNew}
          style={[styles.newTile, cell]}
          accessibilityRole="button"
          accessibilityLabel="New scene"
        >
          <View style={styles.newIcon}>
            <Ionicons name="add" size={scaled(20, tileScale)} color={colors.textPrimary} />
          </View>
          <Text style={styles.newLabel}>New scene</Text>
        </Pressable>
      ) : null}
    </View>
  );
};

const PREVIEW_ICON_PX = 16;

const SceneIconPreview = ({
  scene,
  items,
  fallbackColor,
  scale
}: {
  scene: Scene;
  items: LauncherItem[];
  fallbackColor: string;
  scale: number;
}) => {
  const icons = sceneIconItems(scene, items);
  if (icons.length === 0)
    return <Ionicons name="layers" size={scaled(22, scale)} color={fallbackColor} />;
  return (
    <View style={[previewStyles.grid, { width: scaled(36, scale) }]}>
      {icons.map((item) => (
        <View
          key={item.id}
          style={[previewStyles.cell, { width: scaled(18, scale), height: scaled(18, scale) }]}
        >
          <Icon icon={item.icon} size={scaled(PREVIEW_ICON_PX, scale)} />
        </View>
      ))}
    </View>
  );
};

const previewStyles = StyleSheet.create({
  grid: { width: 36, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  cell: { width: 18, height: 18, alignItems: 'center', justifyContent: 'center' }
});

const createStyles = (colors: ReturnType<typeof useTheme>['colors'], tileScale: number) =>
  StyleSheet.create({
    wrap: { flexDirection: 'row', flexWrap: 'wrap', marginTop: spacing.md },
    centered: { justifyContent: 'center' },
    tile: {
      borderRadius: TILE_RADIUS,
      backgroundColor: colors.panel,
      borderWidth: 1,
      borderColor: colors.neuHighlight,
      padding: spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuShade(colors)
    },
    busy: { opacity: 0.5 },
    iconWrap: {
      height: scaled(40, tileScale),
      width: scaled(40, tileScale),
      borderRadius: 12,
      ...neuInsetStyle(colors),
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.xs
    },
    label: {
      ...typography.caption,
      fontSize: scaled(typography.caption.fontSize, tileScale),
      color: colors.textPrimary,
      textAlign: 'center'
    },
    badge: {
      position: 'absolute',
      top: 6,
      right: 6,
      minWidth: 18,
      height: 18,
      paddingHorizontal: 4,
      borderRadius: 9,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center'
    },
    badgeText: { ...typography.caption, color: colors.onAccent, fontSize: 11 },
    newTile: {
      borderRadius: TILE_RADIUS,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.outline,
      alignItems: 'center',
      justifyContent: 'center'
    },
    newIcon: {
      height: scaled(40, tileScale),
      width: scaled(40, tileScale),
      borderRadius: scaled(20, tileScale),
      backgroundColor: colors.bg,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.xs
    },
    newLabel: {
      ...typography.caption,
      fontSize: scaled(typography.caption.fontSize, tileScale),
      color: colors.textSecondary,
      textAlign: 'center'
    }
  });
