import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { LauncherItem } from '../types/launcher';
import {
  MAX_SCENE_ITEMS,
  MAX_SCENE_NAME_LENGTH,
  DEFAULT_SCENE_DELAY_MS,
  SCENE_DELAY_CHOICES_MS,
  SceneDraft,
  SceneResult
} from '../services/scenes';
import { AnimatedModal } from './AnimatedModal';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { neuInsetStyle, neuRaisedStyle } from '../theme/shadow';

type Props = {
  visible: boolean;
  items: LauncherItem[];
  onClose: () => void;
  onSave: (draft: SceneDraft) => Promise<SceneResult>;
};

const delayLabel = (ms: number) => (ms === 0 ? 'None' : `${ms / 1000}s`);

/** Create a scene: a name, the tiles to open in the order they are tapped, and a wait between them. */
export const SceneEditorModal = ({ visible, items, onClose, onSave }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [delayMs, setDelayMs] = useState<number>(DEFAULT_SCENE_DELAY_MS);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setName('');
    setPicked([]);
    setDelayMs(DEFAULT_SCENE_DELAY_MS);
    setError(null);
  }, [visible]);

  const toggle = (id: string) => {
    setError(null);
    setPicked((current) => {
      if (current.includes(id)) return current.filter((existing) => existing !== id);
      return current.length >= MAX_SCENE_ITEMS ? current : [...current, id];
    });
  };

  const save = async () => {
    const result = await onSave({ name, itemIds: picked, delayMs });
    if (result.ok) onClose();
    else setError(result.error);
  };

  return (
    <AnimatedModal visible={visible} onClose={onClose} variant="sheet">
      <View style={styles.sheet}>
        <View style={styles.handle} />
        <View style={styles.header}>
          <Text style={styles.title}>New scene</Text>
          <Pressable onPress={onClose} accessibilityLabel="Close">
            <Ionicons name="close" size={20} color={colors.textPrimary} />
          </Pressable>
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.content}
        >
          <TextInput
            value={name}
            onChangeText={setName}
            maxLength={MAX_SCENE_NAME_LENGTH}
            placeholder="Scene name, like Stream"
            placeholderTextColor={colors.textSecondary}
            style={styles.input}
            accessibilityLabel="Scene name"
          />
          <Text style={styles.label}>
            Tiles to open, in order ({picked.length}/{MAX_SCENE_ITEMS})
          </Text>
          {items.length === 0 ? (
            <Text style={styles.hint}>Add some apps first, then group them in a scene.</Text>
          ) : (
            <View style={styles.chips}>
              {items.map((item) => {
                const position = picked.indexOf(item.id);
                const active = position >= 0;
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => toggle(item.id)}
                    style={[styles.chip, active && styles.chipActive]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: active }}
                    accessibilityLabel={item.name}
                  >
                    {active ? <Text style={styles.chipOrder}>{position + 1}</Text> : null}
                    <Text
                      style={[styles.chipText, active && styles.chipTextActive]}
                      numberOfLines={1}
                    >
                      {item.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
          <Text style={styles.label}>Wait between tiles</Text>
          <View style={styles.chips}>
            {SCENE_DELAY_CHOICES_MS.map((choice) => {
              const active = choice === delayMs;
              return (
                <Pressable
                  key={choice}
                  onPress={() => setDelayMs(choice)}
                  style={[styles.chip, active && styles.chipActive]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {delayLabel(choice)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <Pressable
            onPress={save}
            style={styles.save}
            accessibilityRole="button"
            accessibilityLabel="Save scene"
          >
            <Text style={styles.saveText}>Save scene</Text>
          </Pressable>
        </ScrollView>
      </View>
    </AnimatedModal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    sheet: {
      backgroundColor: colors.panel,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      paddingTop: spacing.lg,
      maxHeight: '88%'
    },
    content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
    handle: {
      alignSelf: 'center',
      width: 48,
      height: 5,
      borderRadius: radius.pill,
      backgroundColor: colors.outline,
      marginBottom: spacing.md
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: spacing.md,
      paddingHorizontal: spacing.lg
    },
    title: { ...typography.title, color: colors.textPrimary },
    input: {
      ...typography.body,
      height: 44,
      borderRadius: radius.md,
      ...neuInsetStyle(colors),
      paddingHorizontal: spacing.md,
      color: colors.textPrimary
    },
    label: { ...typography.label, color: colors.textSecondary, marginTop: spacing.md },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      minHeight: 44,
      maxWidth: '100%',
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      ...neuRaisedStyle(colors)
    },
    chipActive: { backgroundColor: colors.accent },
    chipText: { ...typography.label, color: colors.textPrimary, flexShrink: 1 },
    chipTextActive: { color: colors.onAccent },
    chipOrder: { ...typography.label, color: colors.onAccent },
    hint: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.sm },
    error: { ...typography.caption, color: colors.danger, marginTop: spacing.md },
    save: {
      marginTop: spacing.lg,
      height: 48,
      borderRadius: radius.pill,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center'
    },
    saveText: { ...typography.subtitle, color: colors.onAccent }
  });
