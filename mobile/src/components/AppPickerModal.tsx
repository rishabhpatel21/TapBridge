import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { ScreenColumn } from './ScreenColumn';
import { Ionicons } from '@expo/vector-icons';
import { SvgXml } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppEntry } from '../types/ws';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';
import type { LauncherGroup } from '../types/launcher';
import { groupName } from '../services/appPickerGroups';
import {
  APP_FILTERS,
  AppFilter,
  AppListRow,
  buildAppRows,
  filterApps
} from '../services/appPickerList';

type Props = {
  visible: boolean;
  apps: AppEntry[];
  loading: boolean;
  iconsLoading?: boolean;
  iconsTotal?: number;
  error?: string;
  addedIds?: string[];
  runningIds?: string[];
  /** When given, the picker shows a group chooser and a Remove button on added apps. */
  groups?: LauncherGroup[];
  targetGroupId?: string;
  onTargetGroupChange?: (id: string) => void;
  /** Group each added app currently shows in (app id -> group id). */
  addedGroupIds?: Record<string, string>;
  onRemove?: (app: AppEntry) => void;
  // When false the picker stays open after Add, so several apps can be added.
  closeOnSelect?: boolean;
  onCreateCustom?: () => void;
  onClose: () => void;
  onRefresh: () => void;
  onSelect: (app: AppEntry) => void;
};

import { neuRaisedStyle, neuInsetStyle } from '../theme/shadow';
const SVG_PREFIX = 'data:image/svg+xml;utf8,';
const ICON_SIZE = 24;
const EMPTY_IDS: string[] = [];

export const AppPickerModal = ({
  visible,
  apps,
  loading,
  iconsLoading = false,
  error,
  addedIds = EMPTY_IDS,
  runningIds = EMPTY_IDS,
  groups,
  targetGroupId,
  onTargetGroupChange,
  addedGroupIds,
  onRemove,
  closeOnSelect = true,
  onCreateCustom,
  onClose,
  onRefresh,
  onSelect
}: Props) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<AppFilter>('all');

  useEffect(() => {
    if (!visible) {
      setQuery('');
      setFilter('all');
    }
  }, [visible]);

  const added = useMemo(() => new Set(addedIds), [addedIds]);
  const running = useMemo(() => new Set(runningIds), [runningIds]);
  const rows = useMemo(
    () => buildAppRows(filterApps(apps, query, filter, added, running)),
    [apps, query, filter, added, running]
  );

  const showList = !loading || apps.length > 0;

  const renderIcon = (app: AppEntry) => {
    const letter = <Text style={styles.iconFallback}>{app.name.slice(0, 1).toUpperCase()}</Text>;
    const uri = app.icon?.dataUri;
    if (!uri) return letter;
    if (uri.startsWith(SVG_PREFIX)) {
      try {
        const xml = decodeURIComponent(uri.slice(SVG_PREFIX.length));
        return <SvgXml xml={xml} width={ICON_SIZE} height={ICON_SIZE} />;
      } catch {
        return letter;
      }
    }
    return <Image source={{ uri }} style={styles.iconImage} />;
  };

  const renderRow = ({ item }: { item: AppListRow }) => {
    if (item.kind === 'header') {
      return <Text style={styles.sectionLetter}>{item.letter}</Text>;
    }
    const isAdded = added.has(item.app.id);
    const canRemove = isAdded && Boolean(onRemove);
    const addedGroup = isAdded && groups ? groupName(groups, addedGroupIds?.[item.app.id]) : '';
    return (
      <View style={styles.row}>
        <View style={styles.iconWrap}>{renderIcon(item.app)}</View>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {item.app.name}
          </Text>
          {addedGroup ? (
            <Text style={styles.rowGroup} numberOfLines={1}>
              In {addedGroup}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={() => (canRemove ? onRemove?.(item.app) : onSelect(item.app))}
          disabled={isAdded && !canRemove}
          accessibilityLabel={`${canRemove ? 'Remove' : isAdded ? 'Added' : 'Add'} ${item.app.name}`}
          style={[
            styles.pill,
            canRemove ? styles.pillRemove : isAdded ? styles.pillAdded : styles.pillAdd
          ]}
        >
          <Text
            style={[
              styles.pillText,
              canRemove
                ? styles.pillTextRemove
                : isAdded
                  ? styles.pillTextAdded
                  : styles.pillTextAdd
            ]}
          >
            {canRemove ? 'Remove' : isAdded ? 'Added' : 'Add'}
          </Text>
        </Pressable>
      </View>
    );
  };

  const done = () => {
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View
        style={[
          styles.screen,
          { paddingTop: insets.top + spacing.sm, paddingBottom: insets.bottom }
        ]}
      >
        <ScreenColumn>
          <View style={styles.header}>
            <Pressable onPress={onClose} style={styles.backButton} accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={20} color={colors.textPrimary} />
            </Pressable>
            <Text style={styles.title}>Add apps</Text>
            {closeOnSelect ? (
              <Pressable
                onPress={onRefresh}
                disabled={loading || iconsLoading}
                style={[styles.refresh, (loading || iconsLoading) && styles.disabled]}
                accessibilityLabel="Refresh apps"
              >
                {iconsLoading ? (
                  <ActivityIndicator size="small" color={colors.textSecondary} />
                ) : (
                  <Ionicons name="refresh-outline" size={18} color={colors.textPrimary} />
                )}
              </Pressable>
            ) : (
              <Pressable onPress={done} style={styles.doneButton}>
                <Text style={styles.doneText}>Done</Text>
              </Pressable>
            )}
          </View>

          <View style={styles.searchRow}>
            <Ionicons name="search" size={16} color={colors.textSecondary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={`Search ${apps.length} apps on this PC`}
              placeholderTextColor={colors.textSecondary}
              style={styles.search}
              autoCorrect={false}
            />
          </View>

          <View style={styles.chips}>
            {APP_FILTERS.map(({ id, label }) => (
              <Pressable
                key={id}
                onPress={() => setFilter(id)}
                style={[styles.chip, filter === id && styles.chipActive]}
                accessibilityState={{ selected: filter === id }}
              >
                <Text style={[styles.chipText, filter === id && styles.chipTextActive]}>
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>

          {groups && groups.length > 0 ? (
            <View style={styles.groupBar}>
              <Text style={styles.groupLabel}>Add to</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {groups.map((group) => {
                  const selected = group.id === targetGroupId;
                  return (
                    <Pressable
                      key={group.id}
                      onPress={() => onTargetGroupChange?.(group.id)}
                      style={[styles.chip, styles.groupChip, selected && styles.chipActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Add new apps to ${group.name}`}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                        {group.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          {!showList ? (
            <View style={styles.center}>
              <ActivityIndicator color={colors.accent} />
              <Text style={styles.muted}>Scanning apps...</Text>
            </View>
          ) : error && apps.length === 0 ? (
            <View style={styles.center}>
              <Text style={styles.error}>{error}</Text>
            </View>
          ) : (
            <FlatList
              data={rows}
              keyExtractor={(row) => row.key}
              renderItem={renderRow}
              contentContainerStyle={styles.list}
              keyboardShouldPersistTaps="handled"
              ListHeaderComponent={
                <>
                  {error ? <Text style={styles.error}>{error}</Text> : null}
                  {onCreateCustom ? (
                    <Pressable onPress={onCreateCustom} style={styles.customRow}>
                      <Ionicons name="globe-outline" size={18} color={colors.textPrimary} />
                      <Text style={styles.customText}>Add a website or custom shortcut</Text>
                      <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                    </Pressable>
                  ) : null}
                </>
              }
              ListEmptyComponent={
                <View style={styles.center}>
                  <Text style={styles.muted}>No apps found.</Text>
                </View>
              }
            />
          )}
        </ScreenColumn>
      </View>
    </Modal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.bg
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.md
    },
    backButton: {
      height: 40,
      width: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    title: {
      ...typography.title,
      flex: 1,
      color: colors.textPrimary
    },
    doneButton: {
      paddingHorizontal: spacing.md,
      height: 36,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent
    },
    doneText: {
      ...typography.label,
      color: colors.onAccent
    },
    refresh: {
      height: 40,
      width: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center'
    },
    disabled: {
      opacity: 0.6
    },
    searchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginHorizontal: spacing.md,
      marginBottom: spacing.sm,
      paddingHorizontal: spacing.md,
      height: 46,
      borderRadius: radius.md,
      ...neuInsetStyle(colors)
    },
    search: {
      ...typography.body,
      flex: 1,
      color: colors.textPrimary
    },
    chips: {
      flexDirection: 'row',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm
    },
    chip: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.glass
    },
    chipActive: {
      backgroundColor: colors.accent
    },
    chipText: {
      ...typography.label,
      color: colors.textSecondary
    },
    chipTextActive: {
      color: colors.onAccent
    },
    list: {
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.lg
    },
    customRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.sm,
      marginTop: spacing.xs,
      borderRadius: radius.md,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.outlineStrong
    },
    customText: {
      ...typography.body,
      flex: 1,
      color: colors.textPrimary
    },
    sectionLetter: {
      ...typography.label,
      color: colors.textSecondary,
      marginTop: spacing.sm,
      marginBottom: spacing.xs
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.xs,
      marginBottom: spacing.xs,
      borderRadius: radius.md,
      ...neuRaisedStyle(colors)
    },
    iconWrap: {
      height: 40,
      width: 40,
      borderRadius: 12,
      backgroundColor: colors.glassStrong,
      alignItems: 'center',
      justifyContent: 'center'
    },
    iconImage: {
      width: ICON_SIZE,
      height: ICON_SIZE,
      resizeMode: 'contain'
    },
    iconFallback: {
      fontFamily: fontFamily.bold,
      fontSize: 16,
      color: colors.textPrimary
    },
    rowTitle: {
      ...typography.subtitle,
      color: colors.textPrimary
    },
    pill: {
      minWidth: 68,
      height: 32,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center'
    },
    pillAdd: {
      backgroundColor: colors.accent
    },
    pillAdded: {
      backgroundColor: colors.glassStrong
    },
    pillRemove: {
      backgroundColor: 'transparent',
      borderWidth: 1,
      borderColor: colors.danger
    },
    pillTextRemove: {
      color: colors.danger
    },
    rowText: {
      flex: 1
    },
    rowGroup: {
      ...typography.caption,
      color: colors.textSecondary
    },
    groupBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm
    },
    groupLabel: {
      ...typography.caption,
      color: colors.textSecondary,
      textTransform: 'uppercase'
    },
    groupChip: {
      marginRight: spacing.xs
    },
    pillText: {
      ...typography.label
    },
    pillTextAdd: {
      color: colors.onAccent
    },
    pillTextAdded: {
      color: colors.textSecondary
    },
    center: {
      alignItems: 'center',
      padding: spacing.lg
    },
    muted: {
      ...typography.label,
      color: colors.textSecondary,
      marginTop: spacing.sm
    },
    error: {
      ...typography.body,
      color: colors.danger
    }
  });
