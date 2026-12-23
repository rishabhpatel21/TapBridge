import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { AnimatedModal } from './AnimatedModal';
import { ScreensMap } from './ScreensMap';
import type { Screen } from '../types/ws';
import {
  PICKER_FILL_LABEL,
  PICKER_MOVE_OFF_NOTE,
  PICKER_NOTE,
  PICKER_NOTE_SHORT,
  PICKER_SUBTITLE,
  PLACEMENT_LAYOUTS,
  layoutLabel,
  pickerMapHeight,
  pickerStart,
  pickerTitle,
  type MissingScreen,
  type PlacementLayout,
  type ScenePlacement
} from '../services/placements';
import { useTheme } from '../theme/ThemeContext';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { dialogLandscape } from '../services/screenLayout';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';
import { neuRaisedStyle } from '../theme/shadow';

const CLOSE_PX = 36;
const BUTTON_HEIGHT_PX = 52;
const BUTTON_GAP_PX = 12;
const DONT_MOVE_WIDTH_PORTRAIT_PX = 120;
const DONT_MOVE_WIDTH_LANDSCAPE_PX = 140;
const CHIP_HEIGHT_PORTRAIT_PX = 36;
const CHIP_HEIGHT_LANDSCAPE_PX = 34;
const DIALOG_WIDTH_PX = 420;
const DIALOG_HEIGHT_RATIO = 0.94;
const MODAL_PADDING_PX = 16;
const SIDE_PADDING_PX = 24;
/** Room around the scrolling part so the chips' shadows are not cut off at its edges. */
const BLEED_PX = 12;

type Props = {
  visible: boolean;
  appName: string;
  screens: Screen[];
  missing: readonly MissingScreen[];
  /** The app's current choice in the draft, if any. */
  current: ScenePlacement | undefined;
  /** The caption under each screen's number: MAIN, another app of the scene, or nothing. */
  captions: ReadonlyMap<string, string>;
  /** Whether the PC lets TapBridge move windows. When off the choice is still kept. */
  moveEnabled: boolean;
  onDone: (screenId: string, layout: PlacementLayout) => void;
  onDontMove: () => void;
  onClose: () => void;
};

/** Which screen an app of a scene opens on, and how it fills it. Closing only closes this. */
export const ScreenPickerSheet = ({
  visible,
  appName,
  screens,
  missing,
  current,
  captions,
  moveEnabled,
  onDone,
  onDontMove,
  onClose
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width, height } = useWindowDimensions();
  const { tablet } = useScreenLayout();
  const landscape = dialogLandscape(width, height);
  const [screenId, setScreenId] = useState<string | null>(null);
  const [layout, setLayout] = useState<PlacementLayout>('keep');

  // Start from the app's own choice, or the main screen with its size kept. Turning the phone
  // must not reset what was chosen, so only a new open does.
  useEffect(() => {
    if (!visible) return;
    const start = pickerStart(current, screens);
    setScreenId(start ? start.screenId : null);
    setLayout(start ? start.layout : 'keep');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const chipHeight = landscape ? CHIP_HEIGHT_LANDSCAPE_PX : CHIP_HEIGHT_PORTRAIT_PX;
  const dialogHeight = Math.min(
    Math.round(height * DIALOG_HEIGHT_RATIO),
    height - 2 * MODAL_PADDING_PX
  );
  const mapHeight = pickerMapHeight(landscape, dialogHeight, tablet);
  // Landscape has no note: the subtitle already says what the note would. Moving off, in red,
  // takes the place of the subtitle there and of the note in portrait.
  const subtitle = landscape
    ? moveEnabled
      ? PICKER_NOTE_SHORT
      : PICKER_MOVE_OFF_NOTE
    : PICKER_SUBTITLE;
  const note = moveEnabled ? PICKER_NOTE : PICKER_MOVE_OFF_NOTE;

  const middle = (
    <>
      <ScreensMap
        screens={screens}
        apps={null}
        height={mapHeight}
        missing={missing}
        selection={{ selectedId: screenId, onSelect: setScreenId, captions }}
      />
      <Text style={styles.label}>{PICKER_FILL_LABEL}</Text>
      <View style={styles.chips}>
        {PLACEMENT_LAYOUTS.map((choice) => {
          const active = choice === layout;
          return (
            <Pressable
              key={choice}
              onPress={() => setLayout(choice)}
              style={[styles.chip, { height: chipHeight }, active && styles.chipActive]}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={layoutLabel(choice)}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
                {layoutLabel(choice)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {landscape ? null : (
        <Text
          style={[styles.note, !moveEnabled && styles.noteDanger]}
          accessibilityLiveRegion="polite"
        >
          {note}
        </Text>
      )}
    </>
  );

  const buttons = (
    <View style={styles.buttons}>
      <Pressable
        onPress={onDontMove}
        style={[
          styles.dontMove,
          { width: landscape ? DONT_MOVE_WIDTH_LANDSCAPE_PX : DONT_MOVE_WIDTH_PORTRAIT_PX }
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Don't move ${appName}`}
      >
        <Text style={styles.dontMoveText}>Don&apos;t move</Text>
      </Pressable>
      <Pressable
        onPress={() => screenId && onDone(screenId, layout)}
        disabled={!screenId}
        style={[styles.done, !screenId && styles.doneDisabled]}
        accessibilityRole="button"
        accessibilityLabel="Done"
        accessibilityState={{ disabled: !screenId }}
      >
        <LinearGradient
          colors={[colors.accent, colors.accentCool]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.doneGradient}
        >
          <Text style={styles.doneText}>Done</Text>
        </LinearGradient>
      </Pressable>
    </View>
  );

  const header = (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
          {pickerTitle(appName)}
        </Text>
        <Text style={[styles.subtitle, landscape && !moveEnabled && styles.noteDanger]}>
          {subtitle}
        </Text>
      </View>
      <Pressable
        onPress={onClose}
        style={styles.closeButton}
        hitSlop={4}
        accessibilityRole="button"
        accessibilityLabel="Close the screen picker"
      >
        <Ionicons name="close" size={18} color={colors.textPrimary} />
      </Pressable>
    </View>
  );

  const body = (
    <>
      {header}
      <ScrollView
        style={styles.middleScroll}
        contentContainerStyle={styles.middle}
        showsVerticalScrollIndicator={false}
      >
        {middle}
      </ScrollView>
      {buttons}
    </>
  );

  return (
    <AnimatedModal
      visible={visible}
      onClose={onClose}
      variant={landscape ? 'center' : 'sheet'}
      closeLabel="Close the screen picker"
    >
      {landscape ? (
        <View
          style={[
            styles.panel,
            styles.panelDialog,
            // Phones dock the dialog on the right; on a tablet it is centred like the others.
            tablet && styles.panelDialogCentred,
            { height: dialogHeight }
          ]}
          accessibilityViewIsModal
        >
          {body}
        </View>
      ) : (
        <View style={[styles.panel, styles.panelSheet]} accessibilityViewIsModal>
          <View style={styles.handle} />
          {body}
        </View>
      )}
    </AnimatedModal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    panel: {
      backgroundColor: colors.panel,
      paddingTop: spacing.md,
      paddingHorizontal: SIDE_PADDING_PX,
      paddingBottom: spacing.md,
      gap: spacing.sm
    },
    panelSheet: { borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl },
    panelDialog: {
      width: DIALOG_WIDTH_PX,
      maxWidth: '100%',
      alignSelf: 'flex-end',
      borderRadius: radius.xl
    },
    panelDialogCentred: { alignSelf: 'center' },
    handle: {
      alignSelf: 'center',
      width: 48,
      height: 5,
      borderRadius: radius.pill,
      backgroundColor: colors.outline
    },
    header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    headerText: { flex: 1, gap: 2 },
    title: { ...typography.title, color: colors.textPrimary },
    subtitle: { fontFamily: fontFamily.medium, fontSize: 12, color: colors.textSecondary },
    closeButton: {
      width: CLOSE_PX,
      height: CLOSE_PX,
      borderRadius: CLOSE_PX / 2,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    middleScroll: { flexShrink: 1, flexGrow: 0, marginHorizontal: -BLEED_PX },
    middle: { gap: spacing.sm, paddingHorizontal: BLEED_PX, paddingVertical: spacing.xs },
    label: { ...typography.label, color: colors.textSecondary },
    chips: { flexDirection: 'row', gap: spacing.xs },
    chip: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 2,
      borderRadius: radius.pill,
      ...neuRaisedStyle(colors)
    },
    chipActive: { backgroundColor: colors.accent },
    chipText: { ...typography.label, color: colors.textPrimary },
    chipTextActive: { color: colors.onAccent },
    note: { fontFamily: fontFamily.medium, fontSize: 11, color: colors.textSecondary },
    noteDanger: { color: colors.danger },
    buttons: { flexDirection: 'row', gap: BUTTON_GAP_PX },
    dontMove: {
      height: BUTTON_HEIGHT_PX,
      borderRadius: radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    dontMoveText: { ...typography.subtitle, color: colors.textPrimary },
    done: { flex: 1, borderRadius: radius.lg, overflow: 'hidden' },
    doneDisabled: { opacity: 0.4 },
    doneGradient: {
      height: BUTTON_HEIGHT_PX,
      alignItems: 'center',
      justifyContent: 'center'
    },
    doneText: { ...typography.subtitle, color: colors.onAccent }
  });
