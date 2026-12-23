import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Rect } from 'react-native-svg';
import { AnimatedModal } from './AnimatedModal';
import { AppIconTile } from './AppIconTile';
import { CloseAppSheet } from './CloseAppSheet';
import { MoveToMenu, type MoveMenuTarget } from './MoveToMenu';
import { ScreensSheet } from './ScreensSheet';
import type { IconSpec } from '../types/launcher';
import type { RunningApp } from '../types/ws';
import { useRunningApps } from '../hooks/useRunningApps';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { useConnectionContext } from '../state/ConnectionContext';
import { useMissingScreens } from '../hooks/useMissingScreens';
import { showScreensButtonOrMissing } from '../services/screens';
import {
  RunningRow,
  buildRunningRows,
  currentScreenId,
  fallbackApps,
  modalNotice,
  moveButtonLabel,
  moveOffered
} from '../services/runningApps';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';
import { neuRaisedStyle } from '../theme/shadow';
import { FadeLift } from './FadeLift';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { ITEM_IN_MS, ITEM_LIFT_PX, itemStaggerDelay } from '../theme/motion';

type ViewHandle = React.ComponentRef<typeof View>;

const ROW_HEIGHT = 58;
const ROW_RADIUS = 18;
const ROW_GAP = 10;
const SIDE_PADDING = 24;
const ICON_SIZE = 36;
const ACTION_SIZE = 40;
const HIT_SLOP = { top: 2, bottom: 2, left: 2, right: 2 };
const DIALOG_WIDTH = 700;
const DOT_SIZE = 8;
/** The list scrolls inside this share of the screen height, so the sheet never fills it. */
const LIST_HEIGHT_PORTRAIT = 0.58;
const LIST_HEIGHT_LANDSCAPE = 0.52;
/** Room around the list so the row shadows are not cut off at its edges. */
const LIST_BLEED_PX = 12;
const HEADER_BUTTON_GAP = 12;
const HANDLE_WIDTH = 48;
const HANDLE_HEIGHT = 5;

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Launcher apps the phone already knows are running. Shown when the PC cannot list its own. */
  launcherRunning: { id: string; name: string }[];
  /** An icon for an id from the PC's app list (a row's appId), from the phone's tiles or that list. */
  iconFor: (id: string) => IconSpec | null;
};

/** Two screens, one in front of the other: the move button's icon. */
const MoveIcon = ({ color }: { color: string }) => (
  <Svg width={20} height={20} viewBox="0 0 20 20" fill="none">
    <Rect x={1.5} y={3} width={8.5} height={7} rx={1.5} stroke={color} strokeWidth={1.5} />
    <Rect x={10} y={10} width={8.5} height={7} rx={1.5} stroke={color} strokeWidth={1.5} />
  </Svg>
);

/** The apps open on the PC. Tap one to bring it to the front, or use its X to close it. */
export const RunningAppsModal = ({ visible, onClose, launcherRunning, iconFor }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { landscape, height } = useScreenLayout();
  const reduceMotion = useReducedMotion();
  const running = useRunningApps(visible);
  const { activePc } = useConnectionContext();
  const [closing, setClosing] = useState<RunningApp | null>(null);
  const [showScreens, setShowScreens] = useState(false);

  const { manage, screens } = running;
  const { missing, appNamesByScreen } = useMissingScreens(screens);
  const canShowScreens = showScreensButtonOrMissing(manage, screens, missing.length);
  // The screens sheet follows the pop-up, and goes away when the PC's screens do (a disconnect).
  useEffect(() => {
    if (showScreens && (!visible || screens.length === 0)) setShowScreens(false);
  }, [showScreens, visible, screens.length]);
  const fallback = useMemo(() => fallbackApps(launcherRunning), [launcherRunning]);
  const apps = manage ? running.apps : fallback;
  const rows = useMemo(
    () => (apps ? buildRunningRows(apps, manage, running.stillOpen, screens) : []),
    [apps, manage, running.stillOpen, screens]
  );
  const note = modalNotice(manage, screens);
  const waiting = manage !== null && apps === null && !running.error;

  const closeSheet = (action: 'close' | 'force_close') => {
    const target = closing;
    setClosing(null);
    if (target) running.act(action, target.id);
  };

  const openCloseSheet = (row: RunningRow) => {
    const app = apps?.find((candidate) => candidate.id === row.id) ?? null;
    if (app) setClosing(app);
  };

  // The move menu: which row it belongs to and where that row is. Each row's own button and row
  // views are measured when the button is tapped.
  const [menu, setMenu] = useState<(MoveMenuTarget & { appId: string }) | null>(null);
  const buttonRefs = useRef<Record<string, ViewHandle | null>>({});
  const rowRefs = useRef<Record<string, ViewHandle | null>>({});
  const closeMenu = useCallback(() => setMenu(null), []);
  const canMove = moveOffered(manage, screens);
  const menuAppListed = menu ? (apps?.some((app) => app.id === menu.appId) ?? false) : false;
  // The menu goes away with everything it depends on: the pop-up, the connection, the app, the
  // PC's permission and its screens.
  useEffect(() => {
    if (menu && (!visible || !running.connected || !menuAppListed || !canMove)) setMenu(null);
  }, [menu, visible, running.connected, menuAppListed, canMove]);

  const openMenu = (row: RunningRow) => {
    const app = apps?.find((candidate) => candidate.id === row.id);
    const button = buttonRefs.current[row.id];
    const rowView = rowRefs.current[row.id];
    if (!app || !button || !rowView) return;
    button.measureInWindow((bx, by, bw, bh) => {
      rowView.measureInWindow((rx, ry, rw, rh) => {
        setMenu({
          appId: app.id,
          appName: app.name,
          currentScreenId: currentScreenId(app, screens),
          button: { x: bx, y: by, width: bw, height: bh },
          row: { x: rx, y: ry, width: rw, height: rh }
        });
      });
    });
  };

  const pickScreen = (screenId: string) => {
    const target = menu;
    setMenu(null);
    if (target) running.move(target.appId, screenId);
  };

  const renderRow = ({ item, index }: { item: RunningRow; index: number }) => (
    <FadeLift
      style={landscape ? styles.rowSlot : undefined}
      delayMs={itemStaggerDelay(index, reduceMotion)}
      durationMs={ITEM_IN_MS}
      lift={ITEM_LIFT_PX}
    >
      <View
        ref={(view) => {
          rowRefs.current[item.id] = view;
        }}
        collapsable={false}
        style={[
          styles.row,
          item.onTop && styles.rowOnTop,
          running.busyId === item.id && styles.rowBusy
        ]}
      >
        <Pressable
          style={styles.rowMain}
          disabled={!item.canFocus}
          onPress={() => running.act('focus', item.id)}
          accessibilityRole={item.canFocus ? 'button' : 'text'}
          accessibilityLabel={item.label}
          accessibilityHint={item.canFocus ? 'Brings it to the front on your PC' : undefined}
        >
          <AppIconTile name={item.name} icon={iconFor(item.iconId)} size={ICON_SIZE} />
          <View style={styles.rowText}>
            <Text style={styles.name} numberOfLines={1}>
              {item.name}
            </Text>
            <View style={styles.stateLine}>
              {item.onTop ? <View style={styles.dot} /> : null}
              <Text
                style={[
                  styles.state,
                  item.onTop && styles.stateOnTop,
                  item.tone === 'danger' && styles.stateDanger
                ]}
                numberOfLines={1}
              >
                {item.stateText}
              </Text>
            </View>
          </View>
        </Pressable>
        {item.showMove ? (
          <Pressable
            ref={(view) => {
              buttonRefs.current[item.id] = view;
            }}
            collapsable={false}
            style={[styles.xButton, menu?.appId === item.id && styles.moveOpen]}
            hitSlop={HIT_SLOP}
            onPress={() => openMenu(item)}
            accessibilityRole="button"
            accessibilityLabel={moveButtonLabel(item.name)}
            accessibilityState={{ expanded: menu?.appId === item.id }}
          >
            <MoveIcon color={colors.textPrimary} />
          </Pressable>
        ) : null}
        {item.showForceClose ? (
          <Pressable
            style={styles.forcePill}
            hitSlop={HIT_SLOP}
            onPress={() => openCloseSheet(item)}
            accessibilityRole="button"
            accessibilityLabel={`Force close ${item.name}`}
          >
            <Text style={styles.forcePillText}>Force close</Text>
          </Pressable>
        ) : item.showClose ? (
          <Pressable
            style={styles.xButton}
            hitSlop={HIT_SLOP}
            onPress={() => openCloseSheet(item)}
            accessibilityRole="button"
            accessibilityLabel={`Close ${item.name}`}
          >
            <Ionicons name="close" size={20} color={colors.textPrimary} />
          </Pressable>
        ) : null}
      </View>
    </FadeLift>
  );

  const shownNotice = running.notice ?? running.error;

  return (
    <AnimatedModal
      visible={visible}
      onClose={onClose}
      variant={landscape ? 'center' : 'sheet'}
      closeLabel="Close the list of running apps"
    >
      <View style={[styles.panel, landscape ? styles.panelDialog : styles.panelSheet]}>
        {landscape ? null : <View style={styles.handle} />}
        <View style={styles.header}>
          <View style={styles.headerText}>
            <Text style={styles.title} accessibilityRole="header">
              Running on your PC
            </Text>
            {manage ? (
              <Text style={styles.subtitle}>Tap an app to bring it to the front.</Text>
            ) : null}
          </View>
          <View style={styles.headerButtons}>
            {canShowScreens ? (
              <Pressable
                style={styles.xButton}
                hitSlop={HIT_SLOP}
                onPress={() => setShowScreens(true)}
                accessibilityRole="button"
                accessibilityLabel="Your PC's screens"
              >
                <Ionicons name="desktop-outline" size={20} color={colors.textPrimary} />
              </Pressable>
            ) : null}
            <Pressable
              style={styles.xButton}
              hitSlop={HIT_SLOP}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close the list of running apps"
            >
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </Pressable>
          </View>
        </View>

        {shownNotice ? (
          <Text style={styles.alert} accessibilityLiveRegion="polite">
            {shownNotice}
          </Text>
        ) : null}

        {waiting ? (
          <View style={styles.empty}>
            <ActivityIndicator color={colors.textSecondary} />
            <Text style={styles.emptyText}>Looking at your PC…</Text>
          </View>
        ) : rows.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No apps are open on your PC.</Text>
          </View>
        ) : (
          <FlatList
            key={landscape ? 'two-columns' : 'one-column'}
            data={rows}
            keyExtractor={(row) => row.id}
            renderItem={renderRow}
            numColumns={landscape ? 2 : 1}
            columnWrapperStyle={landscape ? styles.column : undefined}
            style={[
              styles.listFrame,
              {
                maxHeight: Math.round(
                  height * (landscape ? LIST_HEIGHT_LANDSCAPE : LIST_HEIGHT_PORTRAIT)
                )
              }
            ]}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            extraData={[running.busyId, menu?.appId]}
          />
        )}

        {note ? <Text style={styles.note}>{note}</Text> : null}
      </View>

      <ScreensSheet
        visible={showScreens}
        onClose={() => setShowScreens(false)}
        screens={screens}
        apps={running.apps}
        pcName={activePc?.pcName ?? 'your PC'}
        iconFor={iconFor}
        missing={missing}
        appNamesByScreen={appNamesByScreen}
      />

      <MoveToMenu target={menu} screens={screens} onPick={pickScreen} onClose={closeMenu} />

      <CloseAppSheet
        app={closing}
        icon={closing ? iconFor(closing.appId ?? closing.id) : null}
        onCancel={() => setClosing(null)}
        onClose={() => closeSheet('close')}
        onForceClose={() => closeSheet('force_close')}
      />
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
      gap: spacing.sm,
      maxHeight: '100%'
    },
    panelSheet: { borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
    panelDialog: {
      width: DIALOG_WIDTH,
      maxWidth: '100%',
      alignSelf: 'center',
      borderRadius: radius.xl
    },
    header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    headerText: { flex: 1, gap: 2 },
    headerButtons: { flexDirection: 'row', alignItems: 'center', gap: HEADER_BUTTON_GAP },
    title: { ...typography.title, color: colors.textPrimary },
    subtitle: { fontFamily: fontFamily.medium, fontSize: 12, color: colors.textSecondary },
    handle: {
      alignSelf: 'center',
      width: HANDLE_WIDTH,
      height: HANDLE_HEIGHT,
      borderRadius: radius.pill,
      backgroundColor: colors.outline,
      marginBottom: spacing.xs
    },
    listFrame: { marginHorizontal: -LIST_BLEED_PX },
    list: {
      gap: ROW_GAP,
      paddingHorizontal: LIST_BLEED_PX,
      paddingTop: spacing.xs,
      paddingBottom: LIST_BLEED_PX
    },
    column: { gap: ROW_GAP },
    row: {
      height: ROW_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingLeft: spacing.sm,
      paddingRight: spacing.sm,
      borderRadius: ROW_RADIUS,
      ...neuRaisedStyle(colors)
    },
    rowSlot: { flexGrow: 1, flexBasis: 0, maxWidth: '49.5%' },
    rowOnTop: { borderWidth: 2, borderColor: colors.accent },
    rowBusy: { opacity: 0.6 },
    rowMain: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      height: '100%'
    },
    rowText: { flex: 1, gap: 1 },
    name: { fontFamily: fontFamily.semibold, fontSize: 14, color: colors.textPrimary },
    stateLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    dot: {
      height: DOT_SIZE,
      width: DOT_SIZE,
      borderRadius: DOT_SIZE / 2,
      backgroundColor: colors.success
    },
    state: { fontFamily: fontFamily.medium, fontSize: 11, color: colors.textSecondary },
    stateOnTop: { color: colors.success, fontFamily: fontFamily.semibold },
    stateDanger: { color: colors.danger, fontFamily: fontFamily.semibold },
    xButton: {
      height: ACTION_SIZE,
      width: ACTION_SIZE,
      borderRadius: ACTION_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    moveOpen: { borderWidth: 2, borderColor: colors.accent },
    forcePill: {
      minHeight: ACTION_SIZE,
      paddingHorizontal: spacing.md,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    forcePillText: { fontFamily: fontFamily.semibold, fontSize: 13, color: colors.danger },
    alert: { ...typography.body, color: colors.danger },
    note: { fontFamily: fontFamily.medium, fontSize: 12, color: colors.textSecondary },
    empty: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
    emptyText: { ...typography.body, color: colors.textSecondary }
  });
