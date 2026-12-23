import React, { useEffect, useMemo, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { NeuView } from './NeuView';
import { ObsSheet } from './ObsSheet';
import { ToggleSwitch } from './ToggleSwitch';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';

const SCREEN_ROW_HEIGHT = 62;
const SCENE_ROW_HEIGHT = 46;
const SHADOW_BLEED = 22;
export const OPTIONS_NOTE =
  'Hidden scenes stay in OBS and only disappear from this phone. The scene that is on air always shows.';

type Props = {
  visible: boolean;
  /** All the scenes OBS has, or null once the connection or OBS is gone. */
  scenes: string[] | null;
  hidden: string[];
  keepScreenOn: boolean;
  onClose: () => void;
  onKeepScreenOn: (on: boolean) => void;
  onSceneHidden: (scene: string, hidden: boolean) => void;
};

/** What stays on this phone: whether the screen stays on, and which scenes show. */
export const ObsOptionsSheet = ({
  visible,
  scenes,
  hidden,
  keepScreenOn,
  onClose,
  onKeepScreenOn,
  onSceneHidden
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Keeps the list while the sheet slides away after the connection is gone.
  const last = useRef<string[]>(scenes ?? []);
  useEffect(() => {
    if (scenes) last.current = scenes;
  }, [scenes]);
  const list = scenes ?? last.current;

  const screenRow = (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>SCREEN</Text>
      <NeuView radius={radius.lg} style={styles.screenCard}>
        <Pressable
          style={styles.screenRow}
          onPress={() => onKeepScreenOn(!keepScreenOn)}
          accessibilityRole="switch"
          accessibilityLabel="Keep screen on"
          accessibilityHint="While this OBS screen is open."
          accessibilityState={{ checked: keepScreenOn }}
        >
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Keep screen on</Text>
            <Text style={styles.rowSub}>While this OBS screen is open.</Text>
          </View>
          <ToggleSwitch on={keepScreenOn} />
        </Pressable>
      </NeuView>
    </View>
  );

  const note = <Text style={styles.note}>{OPTIONS_NOTE}</Text>;

  const sceneRows = (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>SCENES ON THIS PHONE</Text>
      <View style={styles.scenes}>
        {list.map((scene) => {
          const shown = !hidden.includes(scene);
          return (
            <NeuView key={scene} radius={radius.md} style={styles.sceneCard}>
              <Pressable
                style={styles.sceneRow}
                onPress={() => onSceneHidden(scene, shown)}
                accessibilityRole="switch"
                accessibilityLabel={`Show ${scene}`}
                accessibilityState={{ checked: shown }}
              >
                <Text
                  style={[styles.sceneName, !shown && styles.hiddenName]}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {scene}
                </Text>
                <ToggleSwitch on={shown} />
              </Pressable>
            </NeuView>
          );
        })}
      </View>
    </View>
  );

  return (
    <ObsSheet visible={visible} title="OBS options" closeLabel="Close options" onClose={onClose}>
      {({ landscape, contentMaxHeight }) =>
        landscape ? (
          <View style={styles.columns}>
            <ScrollView
              style={[styles.column, { maxHeight: contentMaxHeight }]}
              contentContainerStyle={styles.columnContent}
              showsVerticalScrollIndicator={false}
            >
              {screenRow}
              {note}
            </ScrollView>
            <ScrollView
              style={[styles.column, { maxHeight: contentMaxHeight }]}
              contentContainerStyle={styles.columnContent}
              showsVerticalScrollIndicator={false}
            >
              {sceneRows}
            </ScrollView>
          </View>
        ) : (
          <ScrollView
            style={{ maxHeight: contentMaxHeight, flexGrow: 0 }}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
          >
            {screenRow}
            {sceneRows}
            {note}
          </ScrollView>
        )
      }
    </ObsSheet>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    content: {
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: SHADOW_BLEED
    },
    columns: { flexDirection: 'row', alignItems: 'flex-start' },
    column: { flex: 1 },
    columnContent: {
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: SHADOW_BLEED
    },
    section: { gap: spacing.sm },
    sectionLabel: { ...typography.caption, color: colors.textSecondary, letterSpacing: 1 },
    screenCard: { minHeight: SCREEN_ROW_HEIGHT },
    screenRow: {
      minHeight: SCREEN_ROW_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.md
    },
    rowText: { flex: 1, gap: 2 },
    rowTitle: { fontFamily: fontFamily.semibold, fontSize: 14, color: colors.textPrimary },
    rowSub: { ...typography.caption, color: colors.textSecondary },
    scenes: { gap: spacing.sm - 2 },
    sceneCard: { minHeight: SCENE_ROW_HEIGHT },
    sceneRow: {
      minHeight: SCENE_ROW_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.md
    },
    sceneName: { flex: 1, fontFamily: fontFamily.medium, fontSize: 14, color: colors.textPrimary },
    hiddenName: { color: colors.textSecondary },
    note: { ...typography.caption, color: colors.textSecondary }
  });
