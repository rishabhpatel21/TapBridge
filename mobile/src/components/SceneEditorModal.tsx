import React, { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import type { LauncherItem } from '../types/launcher';
import {
  DEFAULT_SCENE_DELAY_MS,
  MAX_SCENE_ITEMS,
  MAX_SCENE_NAME_LENGTH,
  SCENE_DELAY_CHOICES_MS,
  Scene,
  SceneDraft,
  SceneResult,
  canSaveScene,
  existingSceneItemIds,
  filterSceneItems,
  moveSceneItem
} from '../services/scenes';
import {
  buildPlacement,
  canOfferPlacing,
  mapCaption,
  missingScreens,
  otherAppsByScreen,
  placementFor,
  prunePlacements,
  screenNumberOf,
  withPlacement,
  type ScenePlacements
} from '../services/placements';
import { useRunningApps } from '../hooks/useRunningApps';
import { dialogLandscape } from '../services/screenLayout';
import { useConnectionContext } from '../state/ConnectionContext';
import { useLauncherItemsContext } from '../state/LauncherItemsContext';
import { AnimatedModal } from './AnimatedModal';
import { ScreenPickerSheet } from './ScreenPickerSheet';
import { SceneAppGrid } from './SceneAppGrid';
import { SceneOrderStrip, type StripBadge } from './SceneOrderStrip';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { neuInsetStyle, neuRaisedStyle } from '../theme/shadow';

type Props = {
  visible: boolean;
  items: LauncherItem[];
  /** The scene to edit, or null to make a new one. */
  scene: Scene | null;
  onClose: () => void;
  onSave: (draft: SceneDraft) => Promise<SceneResult>;
  /** Asks the owner to confirm and deletes `scene`. Only used when editing. */
  onDelete?: (scene: Scene) => void;
};

const SHEET_HEIGHT_RATIO = 0.9;
const DIALOG_MAX_WIDTH_PX = 820;
const DIALOG_HEIGHT_RATIO = 0.94;
/** Padding AnimatedModal leaves around a centred dialog, on each side. */
const MODAL_PADDING_PX = 16;
/** Room around the grid so tile shadows and number badges are not clipped by its scroll view. */
const GRID_BLEED_PX = 12;
const DELETE_BUTTON_WIDTH_PX = 120;
const CLOSE_BUTTON_PX = 36;
const SEARCH_HEIGHT_PX = 44;

const SAVE_FAILED_MESSAGE = "Couldn't save the scene. Try again.";

const delayLabel = (ms: number) => (ms === 0 ? 'None' : `${ms / 1000} s`);

/**
 * Make or edit a scene: a name, apps picked from a grid (the order they are tapped is the order
 * they open) and a wait between them. Portrait is a sheet; landscape is a two-column dialog.
 */
export const SceneEditorModal = ({ visible, items, scene, onClose, onSave, onDelete }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width, height } = useWindowDimensions();
  const landscape = dialogLandscape(width, height);
  const editing = scene !== null;
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [delayMs, setDelayMs] = useState<number>(DEFAULT_SCENE_DELAY_MS);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [placements, setPlacements] = useState<ScenePlacements | undefined>(undefined);
  const [pickerId, setPickerId] = useState<string | null>(null);
  const { activePc, status } = useConnectionContext();
  const { scenes } = useLauncherItemsContext();
  const pcId = activePc?.pcId ?? null;
  // The PC's screens: listed while the editor is open, the way the running apps pop-up does.
  const running = useRunningApps(visible);
  const screens = running.screens;
  const moveKnown = canOfferPlacing(running.manage);
  const canPick = visible && status === 'connected' && moveKnown && screens.length > 0 && !!pcId;

  // Fill the form when the editor opens. Turning the phone must not run this, so the state lives
  // here and only a new open (or another scene) resets it.
  useEffect(() => {
    if (!visible) return;
    setName(scene ? scene.name : '');
    setPicked(scene ? existingSceneItemIds(scene, items) : []);
    setPlacements(scene?.placements);
    setPickerId(null);
    setDelayMs(scene ? scene.delayMs : DEFAULT_SCENE_DELAY_MS);
    setQuery('');
    setError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, scene?.id]);

  const itemsById = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const pickedItems = useMemo(
    () => picked.flatMap((id) => (itemsById.has(id) ? [itemsById.get(id) as LauncherItem] : [])),
    [picked, itemsById]
  );
  const visibleItems = useMemo(() => filterSceneItems(items, query), [items, query]);
  const keptPlacements = useMemo(() => prunePlacements(placements, picked), [placements, picked]);
  const draft: SceneDraft = {
    name,
    itemIds: picked,
    delayMs,
    ...(keptPlacements ? { placements: keptPlacements } : {})
  };
  // Screens that scenes of this PC use but the PC no longer lists, this draft included.
  const missing = useMemo(
    () =>
      missingScreens(
        [...scenes.filter((other) => other.id !== scene?.id), { placements: keptPlacements }],
        pcId,
        screens.length > 0 ? screens : null
      ),
    [scenes, scene?.id, keptPlacements, pcId, screens]
  );
  const badges = useMemo(() => {
    const result = new Map<string, StripBadge>();
    for (const id of picked) {
      const placement = placementFor(keptPlacements, pcId, id);
      if (!placement) continue;
      const number = screenNumberOf(placement.screenId, screens, missing, placement.number);
      if (number === null) continue;
      result.set(id, {
        number,
        missing: !screens.some((screen) => screen.id === placement.screenId)
      });
    }
    return result;
  }, [picked, keptPlacements, pcId, screens, missing]);
  const pickerItem = pickerId ? (itemsById.get(pickerId) ?? null) : null;
  const captions = useMemo(() => {
    const others = otherAppsByScreen(
      keptPlacements,
      pcId,
      pickedItems.map((item) => ({ id: item.id, name: item.name })),
      pickerId ?? ''
    );
    return new Map(
      screens.map((screen) => [screen.id, mapCaption(screen, others.get(screen.id) ?? [])])
    );
  }, [keptPlacements, pcId, pickedItems, pickerId, screens]);

  // The picker goes away when the connection or the PC's screen list does; the draft stays.
  useEffect(() => {
    if (pickerId && !canPick) setPickerId(null);
  }, [pickerId, canPick]);
  const canSave = canSaveScene(draft) && !saving;

  const toggle = (id: string) => {
    if (picked.includes(id)) {
      setError(null);
      const rest = picked.filter((existing) => existing !== id);
      setPicked(rest);
      setPlacements(prunePlacements(placements, rest));
    } else if (picked.length >= MAX_SCENE_ITEMS) {
      setError(`A scene can open up to ${MAX_SCENE_ITEMS} tiles`);
    } else {
      setError(null);
      setPicked([...picked, id]);
    }
  };

  const choosePlacement = (screenId: string, layout: Parameters<typeof buildPlacement>[1]) => {
    if (pickerId && pcId) {
      const placement = buildPlacement(screenId, layout, screens, missing);
      if (placement) setPlacements(withPlacement(placements, pcId, pickerId, placement));
    }
    setPickerId(null);
  };

  const dropPlacement = () => {
    if (pickerId && pcId) setPlacements(withPlacement(placements, pcId, pickerId, null));
    setPickerId(null);
  };

  const move = (from: number, to: number) =>
    setPicked((current) => moveSceneItem(current, from, to));

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const result = await onSave(draft);
      if (result.ok) onClose();
      else setError(result.error);
    } catch {
      setError(SAVE_FAILED_MESSAGE);
    } finally {
      setSaving(false);
    }
  };

  const title = editing ? 'Edit scene' : 'New scene';
  const emptyStripHint = landscape
    ? 'Tap apps on the right to add them'
    : 'Tap apps below to add them';

  const closeButton = (
    <Pressable
      onPress={onClose}
      style={styles.closeButton}
      accessibilityRole="button"
      accessibilityLabel="Close"
    >
      <Ionicons name="close" size={18} color={colors.textPrimary} />
    </Pressable>
  );

  const nameField = (
    <TextInput
      value={name}
      onChangeText={(text) => {
        setName(text);
        setError(null);
      }}
      maxLength={MAX_SCENE_NAME_LENGTH}
      placeholder="Scene name, like Stream"
      placeholderTextColor={colors.textSecondary}
      style={styles.input}
      accessibilityLabel="Scene name"
      returnKeyType="done"
    />
  );

  const orderBlock = (
    <>
      <View style={styles.labelRow}>
        <Text style={styles.label}>OPENS IN THIS ORDER</Text>
        <Text style={styles.count}>
          {picked.length} of {MAX_SCENE_ITEMS}
        </Text>
      </View>
      <SceneOrderStrip
        picked={pickedItems}
        emptyHint={emptyStripHint}
        compact={landscape}
        onMove={move}
        badges={badges}
        canPick={canPick}
        onPick={(item) => setPickerId(item.id)}
      />
    </>
  );

  const searchField = (
    <View style={styles.search}>
      <Ionicons name="search" size={16} color={colors.textSecondary} />
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search your apps and sites"
        placeholderTextColor={colors.textSecondary}
        style={styles.searchInput}
        accessibilityLabel="Search your apps and sites"
        autoCorrect={false}
        returnKeyType="search"
      />
      {query.length > 0 ? (
        <Pressable onPress={() => setQuery('')} accessibilityLabel="Clear search" hitSlop={8}>
          <Ionicons name="close-circle" size={16} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );

  const grid = (
    <SceneAppGrid
      items={visibleItems}
      pickedIds={picked}
      emptyText={
        items.length === 0
          ? 'Add some apps first, then group them in a scene.'
          : 'No apps match your search.'
      }
      onToggle={toggle}
    />
  );

  const chips = (
    <View style={landscape ? styles.chipsLandscape : styles.chips}>
      {SCENE_DELAY_CHOICES_MS.map((choice) => {
        const active = choice === delayMs;
        return (
          <Pressable
            key={choice}
            onPress={() => setDelayMs(choice)}
            style={[styles.chip, landscape && styles.chipEqual, active && styles.chipActive]}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`Wait ${delayLabel(choice)}`}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>
              {delayLabel(choice)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  const waitBlock = landscape ? (
    <>
      <Text style={styles.label}>WAIT BETWEEN</Text>
      {chips}
    </>
  ) : (
    <View style={styles.waitRow}>
      <Text style={styles.waitLabel}>Wait between</Text>
      {chips}
    </View>
  );

  const errorText = error ? (
    <Text style={styles.error} accessibilityLiveRegion="polite">
      {error}
    </Text>
  ) : null;

  const footer = (
    <View style={styles.footer}>
      {editing && onDelete && scene ? (
        <Pressable
          onPress={() => onDelete(scene)}
          style={styles.deleteButton}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${scene.name}`}
        >
          <Text style={styles.deleteText}>Delete</Text>
        </Pressable>
      ) : null}
      <Pressable
        onPress={save}
        disabled={!canSave}
        style={[styles.save, !canSave && styles.saveDisabled]}
        accessibilityRole="button"
        accessibilityLabel={editing ? 'Save changes' : 'Save scene'}
        accessibilityState={{ disabled: !canSave }}
      >
        <Text style={styles.saveText}>{editing ? 'Save changes' : 'Save scene'}</Text>
      </Pressable>
    </View>
  );

  // Never taller than the room the modal leaves, so the Save row cannot fall off the screen.
  const dialogHeight = Math.min(
    Math.round(height * DIALOG_HEIGHT_RATIO),
    height - 2 * MODAL_PADDING_PX
  );

  const picker = (
    <ScreenPickerSheet
      visible={pickerItem !== null && canPick}
      appName={pickerItem?.name ?? ''}
      screens={screens}
      missing={missing}
      current={pickerId ? placementFor(keptPlacements, pcId, pickerId) : undefined}
      captions={captions}
      moveEnabled={running.manage?.move === true}
      onDone={choosePlacement}
      onDontMove={dropPlacement}
      onClose={() => setPickerId(null)}
    />
  );

  if (landscape) {
    return (
      <AnimatedModal visible={visible} onClose={onClose} variant="center">
        <GestureHandlerRootView
          style={[styles.dialog, { height: dialogHeight, maxWidth: DIALOG_MAX_WIDTH_PX }]}
        >
          <View style={styles.leftColumn}>
            <Text style={styles.title}>{title}</Text>
            <ScrollView
              style={styles.fill}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.leftContent}
            >
              {nameField}
              {orderBlock}
              {waitBlock}
            </ScrollView>
            {errorText}
            {footer}
          </View>
          <View style={styles.rightColumn}>
            <View style={styles.rightHeader}>
              <View style={styles.fill}>{searchField}</View>
              {closeButton}
            </View>
            <ScrollView
              style={styles.gridScrollLandscape}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.gridContentLandscape}
            >
              {grid}
            </ScrollView>
          </View>
        </GestureHandlerRootView>
        {picker}
      </AnimatedModal>
    );
  }

  return (
    <AnimatedModal visible={visible} onClose={onClose} variant="sheet">
      <GestureHandlerRootView
        style={[styles.sheet, { height: Math.round(height * SHEET_HEIGHT_RATIO) }]}
      >
        <View style={styles.handle} />
        <View style={styles.header}>
          <Text style={styles.title}>{title}</Text>
          {closeButton}
        </View>
        <View style={styles.top}>
          {nameField}
          {orderBlock}
          {searchField}
        </View>
        <ScrollView
          style={styles.fill}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >
          {grid}
        </ScrollView>
        <View style={styles.footerWrap}>
          {waitBlock}
          {errorText}
          {footer}
        </View>
      </GestureHandlerRootView>
      {picker}
    </AnimatedModal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    fill: { flex: 1, minHeight: 0 },
    sheet: {
      backgroundColor: colors.panel,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      paddingTop: spacing.sm,
      flexShrink: 1
    },
    dialog: {
      flexDirection: 'row',
      alignSelf: 'center',
      width: '100%',
      backgroundColor: colors.panel,
      borderRadius: radius.xl,
      padding: spacing.md,
      gap: spacing.md,
      flexShrink: 1,
      minHeight: 0
    },
    leftColumn: { flex: 1, gap: spacing.sm, minHeight: 0 },
    leftContent: { gap: spacing.sm },
    rightColumn: { flex: 1, gap: spacing.sm, minHeight: 0 },
    gridScrollLandscape: { flex: 1, minHeight: 0, marginHorizontal: -GRID_BLEED_PX },
    gridContentLandscape: {
      paddingHorizontal: GRID_BLEED_PX,
      paddingTop: spacing.xs,
      paddingBottom: GRID_BLEED_PX
    },
    rightHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    handle: {
      alignSelf: 'center',
      width: 48,
      height: 5,
      borderRadius: radius.pill,
      backgroundColor: colors.outline,
      marginBottom: spacing.sm
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      marginBottom: spacing.sm
    },
    title: { ...typography.title, color: colors.textPrimary },
    closeButton: {
      width: CLOSE_BUTTON_PX,
      height: CLOSE_BUTTON_PX,
      borderRadius: CLOSE_BUTTON_PX / 2,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    top: { paddingHorizontal: spacing.lg, gap: spacing.sm, paddingBottom: spacing.sm },
    scrollContent: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.xs,
      paddingBottom: GRID_BLEED_PX
    },
    input: {
      ...typography.body,
      height: 44,
      borderRadius: radius.md,
      ...neuInsetStyle(colors),
      paddingHorizontal: spacing.md,
      color: colors.textPrimary
    },
    labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    label: { ...typography.label, color: colors.textSecondary },
    count: { ...typography.label, color: colors.textSecondary },
    waitRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      columnGap: spacing.sm,
      rowGap: spacing.xs,
      paddingBottom: spacing.sm
    },
    waitLabel: { ...typography.subtitle, color: colors.textPrimary },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      height: SEARCH_HEIGHT_PX,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.md,
      ...neuInsetStyle(colors)
    },
    searchInput: { ...typography.body, flex: 1, color: colors.textPrimary, paddingVertical: 0 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    chipsLandscape: { flexDirection: 'row', gap: spacing.xs },
    chip: {
      minHeight: 40,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: spacing.sm,
      borderRadius: radius.pill,
      ...neuRaisedStyle(colors)
    },
    chipEqual: { flex: 1, paddingHorizontal: 0 },
    chipActive: { backgroundColor: colors.accent },
    chipText: { ...typography.label, color: colors.textPrimary },
    chipTextActive: { color: colors.onAccent },
    error: { ...typography.caption, color: colors.danger },
    footerWrap: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.xs },
    footer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    deleteButton: {
      width: DELETE_BUTTON_WIDTH_PX,
      height: 48,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    deleteText: { ...typography.subtitle, color: colors.danger },
    save: {
      flex: 1,
      height: 48,
      borderRadius: radius.pill,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center'
    },
    saveDisabled: { opacity: 0.4 },
    saveText: { ...typography.subtitle, color: colors.onAccent }
  });
