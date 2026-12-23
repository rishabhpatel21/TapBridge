import React, { useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { AnimatedModal } from './AnimatedModal';
import { ScreensMap } from './ScreensMap';
import type { IconSpec } from '../types/launcher';
import type { RunningApp, Screen } from '../types/ws';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { useScreensIdentify } from '../hooks/useScreensIdentify';
import {
  IDENTIFY_NOTE,
  IDENTIFY_NOTE_SHORT,
  buildScreenRows,
  screensSubtitle
} from '../services/screens';
import {
  missingNotice,
  missingRowDetail,
  missingRowTitle,
  missingSubtitle,
  type MissingScreen
} from '../services/placements';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';
import { neuInsetStyle, neuRaisedStyle } from '../theme/shadow';

const SIDE_PADDING = 24;
const DIALOG_WIDTH = 700;
const MAP_HEIGHT_PORTRAIT = 212;
const MAP_HEIGHT_LANDSCAPE = 146;
const BUTTON_HEIGHT = 52;
const BUTTON_RADIUS = 16;
const ROW_HEIGHT = 52;
const ROW_RADIUS = 18;
const ROW_GAP = 10;
const TILE_SIZE = 32;
const TILE_RADIUS = 10;
const CLOSE_SIZE = 40;
const NOTICE_HEIGHT = 64;
const NOTICE_RADIUS = 16;
const NOTICE_BADGE = 24;
const HIT_SLOP = { top: 2, bottom: 2, left: 2, right: 2 };
const HANDLE_WIDTH = 48;
const HANDLE_HEIGHT = 5;
const FOOTER_FONT_SIZE = 11;
/** The note or failure message has room for two lines, so it never moves the layout. */
const FOOTER_LINE_HEIGHT = 14;
/** Room around the rows so their shadows are not cut off at the edges of the scroll area. */
const LIST_BLEED_PX = 12;

type Props = {
  visible: boolean;
  onClose: () => void;
  screens: Screen[];
  apps: RunningApp[] | null;
  pcName: string;
  /** An icon for an id from the PC's app list (a row's appId). */
  iconFor: (id: string) => IconSpec | null;
  /** Screens a scene uses that the PC does not list now. */
  missing?: readonly MissingScreen[];
  /** The apps set to each missing screen, by screen id. */
  appNamesByScreen?: ReadonlyMap<string, readonly string[]>;
};

/**
 * Your PC's screens: a small map of how they are arranged, an Identify button that shows a big
 * number on each of them for a few seconds, and one row per screen. It sits above the running
 * apps pop-up, which is another AnimatedModal.
 */
const NO_MISSING: readonly MissingScreen[] = [];
const NO_NAMES: ReadonlyMap<string, readonly string[]> = new Map();

export const ScreensSheet = ({
  visible,
  onClose,
  screens,
  apps,
  pcName,
  iconFor,
  missing = NO_MISSING,
  appNamesByScreen = NO_NAMES
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { landscape, height, insetTop } = useScreenLayout();
  const { waiting, disabled, notice, identify } = useScreensIdentify(visible);
  const rows = useMemo(() => buildScreenRows(screens, apps), [screens, apps]);
  const mainNumber = (screens.find((screen) => screen.main) ?? screens[0])?.number ?? 1;
  const missingInfo = useMemo(
    () => missingNotice(missing, appNamesByScreen, mainNumber),
    [missing, appNamesByScreen, mainNumber]
  );
  const panelMaxHeight = Math.max(240, height - insetTop - spacing.lg);

  // The failure message takes the place of the Identify note: same spot, same small text, and room
  // for two lines, so nothing moves when it appears.
  const footer = (note: string, centred: boolean) => (
    <Text
      style={[styles.footer, centred && styles.footerCentred, notice ? styles.footerDanger : null]}
      numberOfLines={2}
      accessibilityLiveRegion="polite"
      accessibilityRole={notice ? 'alert' : undefined}
    >
      {notice ?? note}
    </Text>
  );

  const identifyButton = (
    <View style={styles.identifyBlock}>
      <Pressable
        onPress={identify}
        disabled={disabled}
        style={[styles.identifyPressable, disabled && styles.identifyBusy]}
        accessibilityRole="button"
        accessibilityLabel="Identify screens"
        accessibilityState={{ disabled, busy: waiting }}
        accessibilityHint="Shows a big number on each screen of your PC"
      >
        <LinearGradient
          colors={[colors.accent, colors.accentCool]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.identifyGradient}
        >
          {waiting ? <ActivityIndicator color={colors.onAccent} size="small" /> : null}
          <Text style={styles.identifyText}>Identify screens</Text>
        </LinearGradient>
      </Pressable>
      {landscape ? null : footer(IDENTIFY_NOTE, true)}
    </View>
  );

  const noticeBox = missingInfo ? (
    <View
      style={styles.noticeBox}
      accessible
      accessibilityLabel={`${missingInfo.title}. ${missingInfo.text}`}
    >
      <View style={styles.noticeBadge}>
        <Text style={styles.noticeBang} maxFontSizeMultiplier={1}>
          !
        </Text>
      </View>
      <View style={styles.noticeText}>
        <Text style={styles.noticeTitle} numberOfLines={1}>
          {missingInfo.title}
        </Text>
        <Text style={styles.noticeBody} numberOfLines={2}>
          {missingInfo.text}
        </Text>
      </View>
    </View>
  ) : null;

  const list = (
    <ScrollView
      style={styles.listScroll}
      contentContainerStyle={styles.list}
      showsVerticalScrollIndicator={false}
    >
      {rows.map((row) => (
        <View
          key={row.id}
          style={styles.row}
          accessible
          accessibilityRole="text"
          accessibilityLabel={row.label}
        >
          <LinearGradient
            colors={[colors.accent, colors.accentCool]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.tile}
          >
            <Text style={styles.tileNumber} maxFontSizeMultiplier={1.2}>
              {row.number}
            </Text>
          </LinearGradient>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {row.title}
            </Text>
            <Text style={styles.rowDetail} numberOfLines={1}>
              {row.detail}
            </Text>
          </View>
        </View>
      ))}
      {missing.map((entry) => (
        <View
          key={entry.id}
          style={[styles.row, styles.rowMissing]}
          accessible
          accessibilityRole="text"
          accessibilityLabel={`${missingRowTitle(entry)}. ${missingRowDetail(entry)}`}
        >
          <View style={[styles.tile, styles.tileMissing]}>
            <Text style={styles.tileNumberMissing} maxFontSizeMultiplier={1.2}>
              {entry.number}
            </Text>
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {missingRowTitle(entry)}
            </Text>
            <Text style={styles.rowDetail} numberOfLines={1}>
              {missingRowDetail(entry)}
            </Text>
          </View>
        </View>
      ))}
    </ScrollView>
  );

  const header = (
    <View style={styles.header}>
      <View style={styles.headerText}>
        <Text style={styles.title} accessibilityRole="header">
          Your PC&apos;s screens
        </Text>
        <Text style={styles.subtitle}>
          {missing.length > 0
            ? missingSubtitle(screens.length, screens.length + missing.length)
            : screensSubtitle(screens.length, pcName)}
        </Text>
      </View>
      <Pressable
        style={styles.closeButton}
        hitSlop={HIT_SLOP}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close the screens list"
      >
        <Ionicons name="close" size={20} color={colors.textPrimary} />
      </Pressable>
    </View>
  );

  return (
    <AnimatedModal
      visible={visible}
      onClose={onClose}
      variant={landscape ? 'center' : 'sheet'}
      closeLabel="Close the screens list"
    >
      <View
        style={[
          styles.panel,
          landscape ? styles.panelDialog : styles.panelSheet,
          { maxHeight: panelMaxHeight }
        ]}
        accessibilityViewIsModal
      >
        {landscape ? null : <View style={styles.handle} />}
        {header}
        {landscape ? (
          <View style={styles.columns}>
            <View style={styles.leftColumn}>
              <ScreensMap
                screens={screens}
                apps={apps}
                iconFor={iconFor}
                height={MAP_HEIGHT_LANDSCAPE}
                missing={missing}
              />
              {identifyButton}
            </View>
            <View style={styles.rightColumn}>
              {noticeBox}
              <Text style={styles.sectionLabel}>SCREENS</Text>
              {list}
              {footer(IDENTIFY_NOTE_SHORT, false)}
            </View>
          </View>
        ) : (
          <>
            <ScreensMap
              screens={screens}
              apps={apps}
              iconFor={iconFor}
              height={MAP_HEIGHT_PORTRAIT}
              missing={missing}
            />
            {noticeBox}
            {identifyButton}
            <Text style={styles.sectionLabel}>SCREENS</Text>
            {list}
          </>
        )}
      </View>
    </AnimatedModal>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    panel: {
      backgroundColor: colors.panel,
      paddingTop: spacing.lg,
      paddingHorizontal: SIDE_PADDING,
      paddingBottom: spacing.md,
      gap: spacing.sm
    },
    panelSheet: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
    panelDialog: {
      width: DIALOG_WIDTH,
      maxWidth: '100%',
      alignSelf: 'center',
      borderRadius: radius.xl
    },
    handle: {
      alignSelf: 'center',
      width: HANDLE_WIDTH,
      height: HANDLE_HEIGHT,
      borderRadius: radius.pill,
      backgroundColor: colors.outline,
      marginBottom: spacing.xs
    },
    header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    headerText: { flex: 1, gap: 2 },
    title: { ...typography.title, color: colors.textPrimary },
    subtitle: { fontFamily: fontFamily.medium, fontSize: 12, color: colors.textSecondary },
    closeButton: {
      height: CLOSE_SIZE,
      width: CLOSE_SIZE,
      borderRadius: CLOSE_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    columns: { flexDirection: 'row', gap: spacing.lg, flexShrink: 1 },
    leftColumn: { flex: 1, gap: spacing.sm },
    rightColumn: { flex: 1, gap: spacing.xs, flexShrink: 1 },
    identifyBlock: { gap: spacing.xs },
    identifyPressable: { borderRadius: BUTTON_RADIUS, overflow: 'hidden' },
    identifyBusy: { opacity: 0.6 },
    identifyGradient: {
      minHeight: BUTTON_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md
    },
    identifyText: { ...typography.subtitle, color: colors.onAccent },
    footer: {
      fontFamily: fontFamily.medium,
      fontSize: FOOTER_FONT_SIZE,
      lineHeight: FOOTER_LINE_HEIGHT,
      minHeight: FOOTER_LINE_HEIGHT * 2,
      color: colors.textSecondary
    },
    footerCentred: { textAlign: 'center' },
    footerDanger: { color: colors.danger },
    sectionLabel: {
      ...typography.label,
      color: colors.textSecondary,
      marginTop: spacing.xs
    },
    listScroll: { flexShrink: 1, marginHorizontal: -LIST_BLEED_PX },
    list: {
      gap: ROW_GAP,
      paddingHorizontal: LIST_BLEED_PX,
      paddingTop: spacing.xs,
      paddingBottom: LIST_BLEED_PX
    },
    row: {
      minHeight: ROW_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.sm,
      borderRadius: ROW_RADIUS,
      ...neuRaisedStyle(colors)
    },
    tile: {
      height: TILE_SIZE,
      width: TILE_SIZE,
      borderRadius: TILE_RADIUS,
      alignItems: 'center',
      justifyContent: 'center'
    },
    tileNumber: { fontFamily: fontFamily.bold, fontSize: 16, color: colors.onAccent },
    noticeBox: {
      minHeight: NOTICE_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.sm,
      borderRadius: NOTICE_RADIUS,
      borderWidth: 1,
      borderColor: colors.accent
    },
    noticeBadge: {
      width: NOTICE_BADGE,
      height: NOTICE_BADGE,
      borderRadius: NOTICE_BADGE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent
    },
    noticeBang: { fontFamily: fontFamily.bold, fontSize: 14, color: colors.onAccent },
    noticeText: { flex: 1, gap: 1 },
    noticeTitle: { fontFamily: fontFamily.semibold, fontSize: 13, color: colors.textPrimary },
    noticeBody: { fontFamily: fontFamily.medium, fontSize: 11, color: colors.textSecondary },
    rowMissing: { opacity: 0.6, ...neuInsetStyle(colors) },
    tileMissing: { backgroundColor: colors.outline },
    tileNumberMissing: { fontFamily: fontFamily.bold, fontSize: 16, color: colors.textSecondary },
    rowText: { flex: 1, gap: 1 },
    rowTitle: { fontFamily: fontFamily.semibold, fontSize: 14, color: colors.textPrimary },
    rowDetail: { fontFamily: fontFamily.medium, fontSize: 11, color: colors.textSecondary }
  });
