import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Scene } from '../services/scenes';
import { GRID_COLUMNS, gridMetrics } from '../services/gridLayout';
import { useTheme } from '../theme/ThemeContext';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { neuShade } from '../theme/shadow';

const TILE_RADIUS = 14; // px

type Props = {
  scenes: Scene[];
  busySceneId: string | null;
  columns?: number;
  /** Centres the row, for tabs that have no app grid above to line up with. */
  centered?: boolean;
  onRun: (scene: Scene) => void;
  onDelete: (scene: Scene) => void;
  onNew: () => void;
};

/** Scenes drawn as tiles under the app grid: a layers icon with a tile-count badge, plus "New scene". */
export const SceneTiles = ({
  scenes,
  busySceneId,
  columns = GRID_COLUMNS,
  centered = false,
  onRun,
  onDelete,
  onNew
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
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
              onLongPress={() => onDelete(scene)}
              disabled={busySceneId !== null}
              style={[styles.tile, cell, busySceneId === scene.id && styles.busy]}
              accessibilityRole="button"
              accessibilityLabel={`Run scene ${scene.name}, ${scene.itemIds.length} tiles`}
              accessibilityHint="Long press to delete"
            >
              <View style={styles.iconWrap}>
                <Ionicons name="layers" size={22} color={colors.accent} />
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
            <Ionicons name="add" size={20} color={colors.textPrimary} />
          </View>
          <Text style={styles.newLabel}>New scene</Text>
        </Pressable>
      ) : null}
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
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
      height: 40,
      width: 40,
      borderRadius: 12,
      backgroundColor: colors.bg,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.xs
    },
    label: { ...typography.caption, color: colors.textPrimary, textAlign: 'center' },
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
      height: 40,
      width: 40,
      borderRadius: 20,
      backgroundColor: colors.bg,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.xs
    },
    newLabel: { ...typography.caption, color: colors.textSecondary, textAlign: 'center' }
  });
