import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { LauncherGroup, LauncherItem } from '../types/launcher';
import { GroupResult, MAX_GROUPS, MAX_GROUP_NAME_LENGTH } from '../services/launcherGroups';
import { itemCategory } from '../services/launcherCategories';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';

type Props = {
  visible: boolean;
  groups: LauncherGroup[];
  items: LauncherItem[];
  onClose: () => void;
  onAdd: (name: string) => Promise<GroupResult>;
  onRename: (id: string, name: string) => Promise<GroupResult>;
  onRemove: (id: string) => Promise<GroupResult>;
  onMove: (from: number, to: number) => Promise<void>;
};

type RowProps = {
  group: LauncherGroup;
  index: number;
  count: number;
  tileCount: number;
  styles: ReturnType<typeof createStyles>;
  iconColor: string;
  onRename: Props['onRename'];
  onRemove: Props['onRemove'];
  onMove: Props['onMove'];
  onError: (message: string | null) => void;
  firstGroupName: string;
};

const GroupRow = ({
  group,
  index,
  count,
  tileCount,
  styles,
  iconColor,
  onRename,
  onRemove,
  onMove,
  onError,
  firstGroupName
}: RowProps) => {
  const [name, setName] = useState(group.name);
  useEffect(() => setName(group.name), [group.name]);

  const commitName = async () => {
    if (name === group.name) return;
    const result = await onRename(group.id, name);
    if (!result.ok) {
      onError(result.error);
      setName(group.name);
    } else {
      onError(null);
    }
  };

  const confirmRemove = () => {
    const moveNote =
      tileCount > 0
        ? `Its ${tileCount} ${tileCount === 1 ? 'tile moves' : 'tiles move'} to ${firstGroupName}.`
        : 'It has no tiles.';
    Alert.alert(`Delete ${group.name}?`, moveNote, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const result = await onRemove(group.id);
          onError(result.ok ? null : result.error);
        }
      }
    ]);
  };

  return (
    <View style={styles.row}>
      <TextInput
        value={name}
        onChangeText={setName}
        onBlur={commitName}
        onSubmitEditing={commitName}
        maxLength={MAX_GROUP_NAME_LENGTH}
        style={styles.rowInput}
        accessibilityLabel={`Rename ${group.name}`}
      />
      <Text style={styles.count}>{tileCount}</Text>
      <Pressable
        onPress={() => onMove(index, index - 1)}
        disabled={index === 0}
        style={[styles.iconBtn, index === 0 && styles.disabled]}
        accessibilityLabel={`Move ${group.name} up`}
      >
        <Ionicons name="chevron-up" size={18} color={iconColor} />
      </Pressable>
      <Pressable
        onPress={() => onMove(index, index + 1)}
        disabled={index === count - 1}
        style={[styles.iconBtn, index === count - 1 && styles.disabled]}
        accessibilityLabel={`Move ${group.name} down`}
      >
        <Ionicons name="chevron-down" size={18} color={iconColor} />
      </Pressable>
      <Pressable
        onPress={confirmRemove}
        disabled={count <= 1}
        style={[styles.iconBtn, count <= 1 && styles.disabled]}
        accessibilityLabel={`Delete ${group.name}`}
      >
        <Ionicons name="trash-outline" size={18} color={iconColor} />
      </Pressable>
    </View>
  );
};

export const ManageGroupsModal = ({
  visible,
  groups,
  items,
  onClose,
  onAdd,
  onRename,
  onRemove,
  onMove
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      setNewName('');
      setError(null);
    }
  }, [visible]);

  const addNew = async () => {
    const result = await onAdd(newName);
    if (result.ok) {
      setNewName('');
      setError(null);
    } else {
      setError(result.error);
    }
  };

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      const id = itemCategory(item, groups);
      map.set(id, (map.get(id) ?? 0) + 1);
    }
    return map;
  }, [items, groups]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Text style={styles.title}>Manage groups</Text>
            <Pressable onPress={onClose} accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {groups.map((group, index) => (
              <GroupRow
                key={group.id}
                group={group}
                index={index}
                count={groups.length}
                tileCount={counts.get(group.id) ?? 0}
                styles={styles}
                iconColor={colors.textPrimary}
                onRename={onRename}
                onRemove={onRemove}
                onMove={onMove}
                onError={setError}
                firstGroupName={
                  (groups.find((candidate) => candidate.id !== group.id) ?? group).name
                }
              />
            ))}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.addRow}>
              <TextInput
                value={newName}
                onChangeText={setNewName}
                onSubmitEditing={addNew}
                maxLength={MAX_GROUP_NAME_LENGTH}
                placeholder="New group name"
                placeholderTextColor={colors.textSecondary}
                style={styles.rowInput}
                returnKeyType="done"
              />
              <Pressable
                onPress={addNew}
                disabled={groups.length >= MAX_GROUPS}
                style={[styles.addBtn, groups.length >= MAX_GROUPS && styles.disabled]}
                accessibilityLabel="Add group"
              >
                <Text style={styles.addText}>Add</Text>
              </Pressable>
            </View>
            <Text style={styles.hint}>
              Up to {MAX_GROUPS} groups. Deleting a group moves its tiles to the first remaining
              group. Controls always stays as its own tab.
            </Text>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.panel,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.lg,
      maxHeight: '88%'
    },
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
      marginBottom: spacing.md
    },
    title: { ...typography.title, color: colors.textPrimary },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.sm },
    rowInput: {
      ...typography.body,
      flex: 1,
      height: 44,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outlineStrong,
      backgroundColor: colors.glass,
      paddingHorizontal: spacing.md,
      color: colors.textPrimary
    },
    count: {
      ...typography.caption,
      color: colors.textSecondary,
      minWidth: 18,
      textAlign: 'center'
    },
    iconBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass
    },
    disabled: { opacity: 0.35 },
    addRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
    addBtn: {
      paddingHorizontal: spacing.lg,
      height: 44,
      borderRadius: radius.pill,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center'
    },
    addText: { ...typography.subtitle, color: colors.onAccent },
    error: { ...typography.caption, color: colors.danger, marginBottom: spacing.xs },
    hint: { ...typography.caption, color: colors.textSecondary, marginTop: spacing.md }
  });
