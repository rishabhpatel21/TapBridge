import React, { useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import type { LauncherItem } from '../types/launcher';
import { gridMetrics } from '../services/gridLayout';
import { Icon } from './Icon';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { neuRaisedStyle } from '../theme/shadow';

const COLUMNS = 4;
const GAP_PX = 8;
const ICON_SIZE_PX = 40;
const OUTLINE_PX = 2;
const BADGE_SIZE_PX = 20;
/** Tile height as a multiple of its width (about 76 x 82). */
const TILE_RATIO = 1.08;

type Props = {
  items: LauncherItem[];
  /** Picked ids in opening order; a tile's badge shows its place here. */
  pickedIds: string[];
  emptyText: string;
  onToggle: (id: string) => void;
};

/** Four-column grid of tiles to pick from. Picked tiles get an accent outline and an order badge. */
export const SceneAppGrid = ({ items, pickedIds, emptyText, onToggle }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [width, setWidth] = useState(0);
  const metrics = useMemo(() => gridMetrics(width, COLUMNS, GAP_PX), [width]);
  const cell = { width: metrics.cellWidth, height: Math.round(metrics.cellWidth * TILE_RATIO) };

  return (
    <View
      style={[styles.wrap, { gap: GAP_PX }]}
      onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
    >
      {items.length === 0 ? <Text style={styles.empty}>{emptyText}</Text> : null}
      {width > 0
        ? items.map((item) => {
            const position = pickedIds.indexOf(item.id);
            const picked = position >= 0;
            return (
              <Pressable
                key={item.id}
                onPress={() => onToggle(item.id)}
                style={[styles.tile, cell]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: picked }}
                accessibilityLabel={picked ? `${item.name}, step ${position + 1}` : item.name}
                accessibilityHint={
                  picked ? 'Tap to remove from the scene' : 'Tap to add to the scene'
                }
              >
                <Icon icon={item.icon} size={ICON_SIZE_PX} />
                <Text numberOfLines={1} style={styles.name}>
                  {item.name}
                </Text>
                {picked ? <View pointerEvents="none" style={styles.outline} /> : null}
                {picked ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{position + 1}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })
        : null}
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    wrap: { flexDirection: 'row', flexWrap: 'wrap' },
    tile: {
      borderRadius: radius.sm,
      ...neuRaisedStyle(colors),
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.xxs
    },
    // Drawn over the tile so a picked tile keeps the same inner size as an unpicked one.
    outline: {
      ...StyleSheet.absoluteFill,
      borderRadius: radius.sm,
      borderWidth: OUTLINE_PX,
      borderColor: colors.accent
    },
    name: {
      ...typography.caption,
      color: colors.textPrimary,
      textAlign: 'center',
      maxWidth: '100%'
    },
    badge: {
      position: 'absolute',
      top: -OUTLINE_PX - 2,
      right: -OUTLINE_PX - 2,
      minWidth: BADGE_SIZE_PX,
      height: BADGE_SIZE_PX,
      borderRadius: BADGE_SIZE_PX / 2,
      paddingHorizontal: 4,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center'
    },
    badgeText: { ...typography.caption, color: colors.onAccent, fontSize: 11 },
    empty: { ...typography.caption, color: colors.textSecondary, paddingVertical: spacing.md }
  });
