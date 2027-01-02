import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ReorderableGrid } from '../components/ReorderableGrid';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useIsFocused } from '@react-navigation/native';
import { RootStackParamList } from '../../App';
import { AddEditModal } from '../components/AddEditModal';
import { AppPickerModal } from '../components/AppPickerModal';
import { SkeletonGrid } from '../components/SkeletonGrid';
import { StateView } from '../components/StateView';
import Animated from 'react-native-reanimated';
import { SlideBanner } from '../components/SlideBanner';
import { StatusDot } from '../components/StatusDot';
import { TabLabel } from '../components/TabLabel';
import { useSlidingPill } from '../hooks/useSlidingPill';
import { formatRelativeTime } from '../services/relativeTime';
import { applyRefusals, refusedTileIds } from '../services/sceneAnswers';
import {
  LauncherNotice,
  NoticeTone,
  dismissTarget,
  noticeDurationMs,
  sceneNoticeTone,
  withMoveProblems
} from '../services/launchNotice';
import { ControlsPanel, type ControlsRequest } from '../components/ControlsPanel';
import type { ControlsSection } from '../components/SectionSwitch';
import { ObsBadge } from '../components/ObsBadge';
import { useObsBadge } from '../hooks/useObsBadge';
import { RunningCard } from '../components/RunningCard';
import { RunningAppsModal } from '../components/RunningAppsModal';
import { BottomBar } from '../components/BottomBar';
import { LauncherTile } from '../components/LauncherTile';
import { groupIdsByItem, resolveTargetGroup } from '../services/appPickerGroups';
import { ManageGroupsModal } from '../components/ManageGroupsModal';
import { SceneTiles } from '../components/SceneTiles';
import { SceneEditorModal } from '../components/SceneEditorModal';
import {
  Scene,
  SceneRunResult,
  planSceneRun,
  runScene,
  sceneResultMessage
} from '../services/scenes';
import {
  acceptPlaceResult,
  launchPlace,
  missingScreens,
  placeNotice,
  placeNoticeParts,
  placeResultsOpen,
  placeRunEntries,
  startPlaceRun,
  type PlaceRun,
  type PlacementLayout
} from '../services/placements';
import { SecuritySettingsModal } from '../components/SecuritySettingsModal';
import { useLauncherItemsContext } from '../state/LauncherItemsContext';
import { useConnectionContext } from '../state/ConnectionContext';
import { IconSpec, LauncherCategory, LauncherItem } from '../types/launcher';
import { LaunchFeedback, createLaunchTracker, launchFeedbackFor } from '../services/launchFeedback';
import {
  DEFAULT_CATEGORY,
  filterByCategory,
  mergeCategoryOrder,
  searchItems
} from '../services/launcherCategories';
import { useTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/colors';
import { useScreenLayout } from '../hooks/useScreenLayout';
import { PHONE_MARGIN } from '../services/screenLayout';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { Ionicons } from '@expo/vector-icons';

import { neuRaisedStyle, neuInsetStyle } from '../theme/shadow';
const RUNNING_POLL_MS = 10_000;
const KNOWN_APPS_KEY = 'tapbridge_known_apps_v1';
const AUTO_ADD_APPS = true;
const defaultAutoIcon: IconSpec = { set: 'Ionicons', name: 'apps', color: '#7fe5ff' };

type Props = NativeStackScreenProps<RootStackParamList, 'Launcher'>;

/** Only a problem gets the red outline; a clean scene run does not. */
const noticeColor = (tone: NoticeTone | undefined, colors: ThemeColors): string => {
  if (tone === 'error') return colors.danger;
  return tone === 'success' ? colors.success : colors.warning;
};

/** Key of the Controls tab in the sliding pill; group ids never start with this. */
const CONTROLS_TAB_KEY = '\u0000controls';

const LauncherScreen = ({ navigation }: Props) => {
  const {
    items,
    loading,
    upsertItem,
    updateItem,
    removeItem,
    reorderItems,
    groups,
    addGroup,
    renameGroup,
    removeGroup,
    moveGroup,
    scenes,
    addScene,
    updateScene,
    refreshPlacements,
    removeScene
  } = useLauncherItemsContext();
  const {
    status,
    connectionPhase,
    tlsErrorCode,
    send,
    controls,
    ip,
    apps,
    runningIds,
    appsLoading,
    iconsLoading,
    iconsTotal,
    appsError,
    requestApps,
    activePc,
    connect,
    disconnect,
    isRevoked,
    lastLaunchStatus,
    forgetPc,
    renamePc
  } = useConnectionContext();
  const [showModal, setShowModal] = useState(false);
  const [showSceneEditor, setShowSceneEditor] = useState(false);
  const [editingScene, setEditingScene] = useState<Scene | null>(null);
  const [runningSceneId, setRunningSceneId] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [showRunning, setShowRunning] = useState(false);
  const [editingItem, setEditingItem] = useState<LauncherItem | undefined>(undefined);
  const [actionNotice, setActionNotice] = useState<LauncherNotice | null>(null);
  const noticeIdRef = useRef(0);
  // Every notice gets its own id, so one with the same words and tone as the last still gets a timer.
  const showNotice = (text: string, tone: NoticeTone) =>
    setActionNotice({ id: (noticeIdRef.current += 1), text, tone });
  const [dismissedStatus, setDismissedStatus] = useState<typeof lastLaunchStatus>(null);
  const { colors, scheme, toggleTheme } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { landscape, columns, insetLeft, insetRight, insetTop, tablet, railWidth, margin } =
    useScreenLayout();
  // Tablets widen the side margins as a whole, so the header, search, tabs, grid and Running card
  // keep the same relation to each other as on a phone.
  const extraMargin = tablet ? margin - PHONE_MARGIN : 0;
  const knownAppsRef = useRef<Set<string> | null>(null);
  const [knownLoaded, setKnownLoaded] = useState(false);

  const [selectedCategory, setActiveCategory] = useState<LauncherCategory>(DEFAULT_CATEGORY);
  const [showGroups, setShowGroups] = useState(false);
  const [pickerGroupId, setPickerGroupId] = useState<string | null>(null);
  // The selected group may have just been deleted; fall back to the first one.
  const activeCategory = groups.some((group) => group.id === selectedCategory)
    ? selectedCategory
    : (groups[0]?.id ?? DEFAULT_CATEGORY);
  const [searchOpen, setSearchOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [controlsRequest, setControlsRequest] = useState<ControlsRequest | null>(null);
  const focused = useIsFocused();
  const [controlsSection, setControlsSection] = useState<ControlsSection | null>(null);
  // The OBS panel polls for itself; the badge refreshes everywhere else it is on screen.
  const obsBadge = useObsBadge({
    homeVisible: focused,
    panelPolling: controlsOpen && !searchOpen && controlsSection === 'obs'
  });
  // A request is for one opening only. Closing Controls, or opening it the normal way, drops it.
  const openControls = () => {
    setControlsRequest(null);
    setControlsOpen(true);
  };
  useEffect(() => {
    if (controlsOpen) return;
    setControlsRequest(null);
    setControlsSection(null);
  }, [controlsOpen]);
  /** The badge opens Controls on the OBS tab, also when Controls is already open on Media. */
  const openObsControls = () => {
    closeSearch();
    setEditing(false);
    setControlsOpen(true);
    setControlsRequest({ section: 'obs', nonce: Date.now() });
  };
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(false);
  const searching = searchOpen && query.trim().length > 0;
  const gridData = useMemo(
    () => (searching ? searchItems(items, query) : filterByCategory(items, activeCategory, groups)),
    [items, activeCategory, searching, query, groups]
  );
  const closeSearch = () => {
    setSearchOpen(false);
    setQuery('');
  };

  useEffect(() => {
    let mounted = true;
    const loadKnown = async () => {
      try {
        const raw = await AsyncStorage.getItem(KNOWN_APPS_KEY);
        if (!mounted) return;
        if (raw) {
          const parsed = JSON.parse(raw) as string[];
          knownAppsRef.current = new Set(parsed);
        } else {
          knownAppsRef.current = null;
        }
      } catch {
        knownAppsRef.current = null;
      }
      setKnownLoaded(true);
    };
    loadKnown();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!knownLoaded || apps.length === 0) return;
    const currentIds = new Set(apps.map((app) => app.id));
    if (knownAppsRef.current === null) {
      knownAppsRef.current = currentIds;
      AsyncStorage.setItem(KNOWN_APPS_KEY, JSON.stringify([...currentIds])).catch(() => {
        // ignore
      });
      return;
    }

    const known = knownAppsRef.current;
    const newApps = apps.filter((app) => !known.has(app.id));
    if (AUTO_ADD_APPS && newApps.length > 0) {
      newApps.forEach((app) => {
        const iconSpec: IconSpec =
          app.icon?.dataUri && app.icon.dataUri.length > 0
            ? { type: 'image', uri: app.icon.dataUri }
            : defaultAutoIcon;
        upsertItem({
          id: app.id,
          name: app.name,
          kind: 'app',
          target: app.target,
          icon: iconSpec
        });
      });
    }

    knownAppsRef.current = currentIds;
    AsyncStorage.setItem(KNOWN_APPS_KEY, JSON.stringify([...currentIds])).catch(() => {
      // ignore
    });
  }, [apps, knownLoaded, upsertItem]);

  useEffect(() => {
    if (apps.length === 0 || items.length === 0) return;
    apps.forEach((app) => {
      const dataUri = app.icon?.dataUri;
      if (!dataUri) return;
      const existing = items.find((item) => item.id === app.id && item.kind === 'app');
      if (!existing) return;
      if ('uri' in existing.icon && existing.icon.uri === dataUri) return;
      if ('uri' in existing.icon) return;
      updateItem({
        ...existing,
        icon: { type: 'image', uri: dataUri }
      });
    });
  }, [apps, items, updateItem]);

  // A new PC echoes the request id of a launch on its answer, which names the tile. An older PC
  // does not, and its answer belongs to the tile tapped last that is still waiting.
  const launchTracker = useRef(createLaunchTracker()).current;
  const [launchFeedback, setLaunchFeedback] = useState<{
    id: string;
    result: LaunchFeedback;
  } | null>(null);
  useEffect(() => {
    if (!lastLaunchStatus) return;
    const shown = launchFeedbackFor(
      launchTracker.take(lastLaunchStatus.requestId),
      lastLaunchStatus.outcome
    );
    if (shown) setLaunchFeedback(shown);
  }, [lastLaunchStatus, launchTracker]);
  const clearLaunchFeedback = useCallback(() => setLaunchFeedback(null), []);

  const failedStatusShown =
    lastLaunchStatus?.outcome === 'failed' && lastLaunchStatus !== dismissedStatus;
  const banner: LauncherNotice | null =
    actionNotice ??
    (failedStatusShown
      ? { id: 0, text: lastLaunchStatus?.message ?? 'Launch failed.', tone: 'error' }
      : null);
  // Dismiss only what the banner shows. A failed launch hidden behind a notice is still unseen, so it
  // appears once the notice clears.
  const dismissBanner = () => {
    if (dismissTarget(Boolean(actionNotice)) === 'notice') setActionNotice(null);
    else setDismissedStatus(lastLaunchStatus);
  };
  // Every banner clears itself. A new or updated message gets a fresh timer.
  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(dismissBanner, noticeDurationMs(banner.tone));
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [banner?.id, banner?.text, banner?.tone, failedStatusShown ? lastLaunchStatus : null]);

  const handleLaunch = (item: LauncherItem) => {
    if (isRevoked) {
      showNotice('Access revoked by PC owner. Pair this device again to reconnect.', 'error');
      return;
    }
    if (status !== 'connected') {
      showNotice('Not authenticated with PC yet. Reconnect from the Connection screen.', 'error');
      return;
    }
    setActionNotice(null);
    send({
      type: 'launch',
      payload: {
        requestId: launchTracker.begin(item.id),
        id: item.id,
        name: item.name,
        kind: item.kind,
        target: item.target
      }
    });
  };

  const sendLaunch = (
    item: LauncherItem,
    place?: { screenId: string; layout: PlacementLayout },
    onRequestId?: (requestId: string) => void
  ) => {
    // Scene launches show no tile feedback; an empty tile id keeps their answers apart.
    const requestId = launchTracker.begin('');
    onRequestId?.(requestId);
    return Promise.resolve(
      send({
        type: 'launch',
        payload: {
          requestId,
          id: item.id,
          name: item.name,
          kind: item.kind,
          target: item.target,
          ...(place ? { place } : {})
        }
      })
    );
  };

  // What the PC says about moving the windows of the scene that just ran. Results are added to the
  // notice for a while after the last launch; a new run or a lost connection ends them.
  const placeRunRef = useRef<{
    token: number;
    run: PlaceRun;
    base: string | null;
    /** How the scene's launches went, kept apart from the banner so dismissing it changes nothing. */
    launchTone: NoticeTone;
    lastLaunchAt: number;
  } | null>(null);
  const placeTokenRef = useRef(0);
  // The scene that ran last: which request belongs to which tile, and which tiles the PC refused.
  const sceneRunRef = useRef<{
    token: number;
    requestItems: Map<string, string>;
    /** Set once every launch is sent; the notice is built from it. */
    summary: { result: SceneRunResult; total: number } | null;
  } | null>(null);
  // The newest answers, for a scene run that started under an older render.
  const launchAnswersRef = useRef(controls.launchAnswers);
  launchAnswersRef.current = controls.launchAnswers;
  const seenLaunchSeq = useRef(controls.launchAnswers[controls.launchAnswers.length - 1]?.seq ?? 0);
  const seenPlaceSeq = useRef(controls.placeResults[controls.placeResults.length - 1]?.seq ?? 0);
  const placeTone = (launchTone: NoticeTone, run: PlaceRun) =>
    withMoveProblems(launchTone, placeNoticeParts(run, mainScreenNumber()).length);
  const mainScreenNumber = () =>
    ((controls.runningScreens ?? []).find((screen) => screen.main) ?? controls.runningScreens?.[0])
      ?.number ?? 1;

  const handleRunScene = async (scene: Scene) => {
    if (runningSceneId) return;
    if (isRevoked) {
      showNotice('Access revoked by PC owner. Pair this device again to reconnect.', 'error');
      return;
    }
    if (status !== 'connected') {
      showNotice('Not authenticated with PC yet. Reconnect from the Connection screen.', 'error');
      return;
    }
    setRunningSceneId(scene.id);
    setActionNotice(null);
    const plan = planSceneRun(scene, items);
    const pcId = activePc?.pcId ?? null;
    const manage = controls.runningManage;
    const screens = controls.runningScreens ?? [];
    const missing = missingScreens(scenes, pcId, screens.length > 0 ? screens : null);
    const entries = placeRunEntries(scene.placements, pcId, plan.run, manage, screens, missing);
    const token = (placeTokenRef.current += 1);
    placeRunRef.current =
      entries.size > 0
        ? {
            token,
            run: startPlaceRun(entries),
            base: null,
            launchTone: 'success',
            lastLaunchAt: Date.now()
          }
        : null;
    const requestItems = new Map<string, string>();
    sceneRunRef.current = { token, requestItems, summary: null };
    const result = await runScene(
      plan,
      (item) => {
        if (placeRunRef.current?.token === token) placeRunRef.current.lastLaunchAt = Date.now();
        return sendLaunch(item, launchPlace(scene.placements, pcId, item.id, manage), (requestId) =>
          requestItems.set(requestId, item.id)
        );
      },
      (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms))
    );
    setRunningSceneId(null);
    const run = sceneRunRef.current;
    if (run?.token !== token) return;
    run.summary = { result, total: scene.itemIds.length };
    showSceneNotice(run);
  };

  // The scene notice, counting tiles the PC refused as failed. Built again when a refusal arrives
  // after the summary was first shown.
  const showSceneNotice = (run: NonNullable<typeof sceneRunRef.current>) => {
    if (!run.summary) return;
    const refused = refusedTileIds(launchAnswersRef.current, run.requestItems);
    const result = applyRefusals(run.summary.result, refused);
    const base = sceneResultMessage(result, items, run.summary.total);
    const launchTone = sceneNoticeTone(result, run.summary.total);
    const active = placeRunRef.current?.token === run.token ? placeRunRef.current : null;
    if (active) {
      active.base = base;
      active.launchTone = launchTone;
    }
    showNotice(
      active ? placeNotice(base, active.run, mainScreenNumber()) : base,
      active ? placeTone(launchTone, active.run) : launchTone
    );
  };

  // A refusal can arrive while the scene is still running or just after its notice was shown.
  useEffect(() => {
    const fresh = controls.launchAnswers.filter((entry) => entry.seq > seenLaunchSeq.current);
    if (fresh.length === 0) return;
    seenLaunchSeq.current = fresh[fresh.length - 1].seq;
    const run = sceneRunRef.current;
    if (!run?.summary) return;
    if (refusedTileIds(fresh, run.requestItems).size === 0) return;
    showSceneNotice(run);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls.launchAnswers]);

  // Results of the moves arrive after the launches. Late ones, and ones for another run, are ignored.
  useEffect(() => {
    // Every answer that arrived since the last look, not only the newest one.
    const fresh = controls.placeResults.filter((entry) => entry.seq > seenPlaceSeq.current);
    if (fresh.length === 0) return;
    seenPlaceSeq.current = fresh[fresh.length - 1].seq;
    const active = placeRunRef.current;
    if (!active || status !== 'connected') return;
    if (!placeResultsOpen(active.lastLaunchAt, Date.now())) return;
    const noticeText = () =>
      active.base === null ? null : placeNotice(active.base, active.run, mainScreenNumber());
    const before = noticeText();
    for (const entry of fresh) {
      const next = acceptPlaceResult(active.run, entry.info);
      if (next) active.run = next;
    }
    // A result that adds nothing to the text must not bring back a notice that was closed.
    const after = noticeText();
    if (after !== null && after !== before) {
      showNotice(after, placeTone(active.launchTone, active.run));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controls.placeResults]);

  useEffect(() => {
    if (status !== 'connected') placeRunRef.current = null;
  }, [status]);

  // Keep each scene's remembered screen numbers and sizes up to date with what the PC lists.
  const pcIdNow = activePc?.pcId ?? null;
  useEffect(() => {
    const listed = controls.runningScreens;
    if (!pcIdNow || !listed || listed.length === 0) return;
    void refreshPlacements(pcIdNow, listed);
  }, [controls.runningScreens, scenes, pcIdNow, refreshPlacements]);

  const openSceneEditor = (scene: Scene | null) => {
    setEditingScene(scene);
    setShowSceneEditor(true);
  };

  const confirmRemoveScene = (scene: Scene) =>
    Alert.alert(`Delete ${scene.name}?`, 'Its tiles stay in your launcher.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          removeScene(scene.id);
          setShowSceneEditor(false);
        }
      }
    ]);

  const runningItems = useMemo(
    () => items.filter((item) => item.kind === 'app' && runningIds.includes(item.id)),
    [items, runningIds]
  );

  const iconForRunning = useCallback(
    (id: string): IconSpec | null => {
      const item = items.find((candidate) => candidate.id === id);
      if (item) return item.icon;
      const uri = apps.find((app) => app.id === id)?.icon?.dataUri;
      return uri ? { type: 'image', uri } : null;
    },
    [items, apps]
  );

  useEffect(() => {
    if (status !== 'connected') return;
    send({ type: 'list_running' });
    const timer = setInterval(() => send({ type: 'list_running' }), RUNNING_POLL_MS);
    return () => clearInterval(timer);
  }, [status, send]);

  const openAdd = () => {
    if (isRevoked) {
      navigation.replace('Connection');
      return;
    }
    setPickerGroupId(null);
    setShowPicker(true);
    if (apps.length === 0) requestApps(false, true);
  };

  const openCustom = () => {
    setShowPicker(false);
    setEditingItem(undefined);
    setShowModal(true);
  };

  const addedIds = useMemo(() => items.map((item) => item.id), [items]);
  const addedGroupIds = useMemo(() => groupIdsByItem(items, groups), [items, groups]);
  const targetGroupId = resolveTargetGroup(groups, pickerGroupId ?? activeCategory);

  const openEdit = (item: LauncherItem) => {
    setEditingItem(item);
    setShowModal(true);
  };

  const connectionLabel =
    connectionPhase === 'authenticated'
      ? 'authenticated'
      : connectionPhase === 'revoked'
        ? 'revoked'
        : status;

  const offline = status === 'disconnected' && !isRevoked;
  const pcLabel = activePc?.pcName ?? 'your PC';
  const stateView =
    isRevoked || loading ? null : status === 'connecting' ? (
      <StateView
        icon="radio-outline"
        art="empty-no-pc"
        title="Looking for your PC"
        busy
        body="Make sure TapBridge is open on your PC and both devices are on the same Wi-Fi."
        secondary={{
          label: 'Cancel',
          onPress: () => {
            disconnect();
            navigation.replace('Connection');
          }
        }}
      />
    ) : status === 'error' ? (
      <StateView
        icon="alert"
        art="empty-offline"
        tone="danger"
        title="Connection lost"
        body={`We could not reach ${pcLabel}. Last seen ${formatRelativeTime(activePc?.lastConnectedAt)}.`}
        hint="Check that the PC is awake and on Wi-Fi"
        primary={{ label: 'Reconnect', onPress: connect }}
        secondary={{ label: 'Use another PC', onPress: () => navigation.replace('Connection') }}
      />
    ) : null;

  const { onTabLayout, pillStyle } = useSlidingPill(
    controlsOpen ? CONTROLS_TAB_KEY : activeCategory
  );

  const topControls = searchOpen ? (
    <View style={[styles.searchField, landscape && styles.inHeader]}>
      <Ionicons name="search" size={16} color={colors.textSecondary} />
      <TextInput
        autoFocus
        value={query}
        onChangeText={setQuery}
        placeholder="Search apps and websites"
        placeholderTextColor={colors.textSecondary}
        style={styles.searchInput}
        returnKeyType="search"
        autoCorrect={false}
      />
    </View>
  ) : (
    <View style={[styles.tabs, landscape && styles.inHeader]}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsContent}
      >
        <Animated.View pointerEvents="none" style={[styles.tabPill, pillStyle]} />
        {groups.map(({ id, name: label }) => {
          const active = !controlsOpen && id === activeCategory;
          return (
            <Pressable
              key={id}
              onPress={() => {
                setEditing(false);
                setControlsOpen(false);
                setActiveCategory(id);
              }}
              style={styles.tab}
              onLayout={onTabLayout(id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <TabLabel
                active={active}
                inactiveColor={colors.textSecondary}
                activeColor={colors.onAccent}
                style={styles.tabText}
              >
                {label}
              </TabLabel>
            </Pressable>
          );
        })}
        <Pressable
          onPress={openControls}
          style={styles.tab}
          onLayout={onTabLayout(CONTROLS_TAB_KEY)}
          accessibilityRole="tab"
          accessibilityState={{ selected: controlsOpen }}
        >
          <TabLabel
            active={controlsOpen}
            inactiveColor={colors.textSecondary}
            activeColor={colors.onAccent}
            style={styles.tabText}
          >
            Controls
          </TabLabel>
        </Pressable>
      </ScrollView>
      <Pressable
        onPress={() => setShowGroups(true)}
        style={styles.manageGroups}
        accessibilityRole="button"
        accessibilityLabel="Manage groups"
      >
        <Ionicons name="options-outline" size={18} color={colors.textPrimary} />
      </Pressable>
    </View>
  );

  return (
    <LinearGradient
      colors={[colors.bg, colors.bgElevated]}
      style={[
        styles.container,
        { paddingTop: Math.max(insetTop + spacing.xs, landscape ? spacing.md : spacing.xl) },
        landscape && {
          paddingLeft: insetLeft,
          paddingRight: insetRight + railWidth
        },
        extraMargin > 0 && {
          paddingLeft: (landscape ? insetLeft : 0) + extraMargin,
          paddingRight: (landscape ? insetRight + railWidth : 0) + extraMargin
        }
      ]}
    >
      <View style={styles.orb} />
      <View style={styles.orbAccent} />
      <View style={[styles.header, landscape && styles.headerLandscape]}>
        <View
          style={[
            styles.pcPill,
            landscape && styles.pcPillLandscape,
            obsBadge.visible && styles.pcPillWithBadge,
            obsBadge.visible && landscape && styles.pcPillLandscapeWithBadge
          ]}
        >
          <StatusDot status={status} />
          <View style={styles.pcText}>
            <Text style={styles.pcName} numberOfLines={1}>
              {activePc ? activePc.pcName : ip ? `Connected to ${ip}` : 'No PC selected'}
            </Text>
            {activePc ? (
              <Text style={styles.pcMeta} numberOfLines={1}>
                {connectionLabel} · {activePc.ip}
              </Text>
            ) : null}
          </View>
          {obsBadge.visible ? (
            <ObsBadge
              state={obsBadge.obs}
              receivedAt={obsBadge.receivedAt}
              onPress={openObsControls}
            />
          ) : null}
        </View>
        {landscape ? <View style={styles.headerTabs}>{topControls}</View> : null}
        <Pressable
          onPress={() => {
            if (searchOpen) return closeSearch();
            setControlsOpen(false);
            setSearchOpen(true);
          }}
          style={styles.searchButton}
          accessibilityLabel={searchOpen ? 'Close search' : 'Search shortcuts'}
        >
          <Ionicons name={searchOpen ? 'close' : 'search'} size={18} color={colors.textPrimary} />
        </Pressable>
      </View>

      <SlideBanner visible={isRevoked || status !== 'connected'}>
        {isRevoked ? (
          <View
            style={[
              styles.disconnectedBanner,
              { borderColor: colors.danger, backgroundColor: 'rgba(255, 107, 107, 0.14)' }
            ]}
          >
            <Text style={styles.disconnectedText}>
              Access revoked by PC owner. Pair this device again to reconnect.
            </Text>
            <Text style={styles.disconnectedLink} onPress={() => navigation.replace('Connection')}>
              Pair again
            </Text>
          </View>
        ) : status !== 'connected' ? (
          <View style={styles.disconnectedBanner}>
            <Text style={styles.disconnectedText}>
              {status === 'connecting'
                ? 'Authenticating with PC...'
                : 'You are offline. Showing last saved apps.'}
            </Text>
            <Text style={styles.disconnectedLink} onPress={connect}>
              Reconnect
            </Text>
          </View>
        ) : null}
      </SlideBanner>

      <SlideBanner visible={Boolean(banner)}>
        <View
          style={[styles.disconnectedBanner, { borderColor: noticeColor(banner?.tone, colors) }]}
        >
          <Text style={styles.disconnectedText}>{banner?.text}</Text>
          <Pressable
            onPress={dismissBanner}
            accessibilityRole="button"
            accessibilityLabel="Dismiss message"
            hitSlop={spacing.md}
          >
            <Ionicons name="close" size={18} color={colors.textSecondary} />
          </Pressable>
        </View>
      </SlideBanner>

      {stateView ? (
        stateView
      ) : (
        <View
          style={[styles.content, offline && styles.contentOffline]}
          pointerEvents={offline ? 'none' : 'auto'}
        >
          {landscape ? null : topControls}

          {controlsOpen && !searchOpen ? (
            <ControlsPanel
              request={controlsRequest}
              onRequestHandled={() => setControlsRequest(null)}
              onSectionChange={setControlsSection}
            />
          ) : loading ? (
            <SkeletonGrid
              title="Loading your apps"
              subtitle={`Reading saved apps for ${pcLabel}`}
              footnote="This usually takes a few seconds"
            />
          ) : (
            <ScrollView
              contentContainerStyle={[styles.list, landscape && styles.listLandscape]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {editing ? (
                <View style={styles.editBar}>
                  <Text style={styles.editHint}>Drag to rearrange · tap a tile to edit</Text>
                  <Pressable
                    onPress={() => setEditing(false)}
                    style={styles.doneButton}
                    accessibilityRole="button"
                    accessibilityLabel="Done editing"
                  >
                    <Text style={styles.doneText}>Done</Text>
                  </Pressable>
                </View>
              ) : null}
              {gridData.length === 0 ? (
                <View style={styles.emptyState}>
                  <Text style={styles.emptyTitle}>
                    {searching ? 'No matches' : 'Nothing in this tab yet'}
                  </Text>
                  <Text style={styles.subtitle}>
                    {searching
                      ? 'Try a different name.'
                      : 'Use Add apps to create a shortcut, or move one here from Edit.'}
                  </Text>
                </View>
              ) : (
                <ReorderableGrid
                  items={gridData}
                  columns={columns}
                  editing={editing && !searching}
                  onReorder={(next) =>
                    reorderItems(mergeCategoryOrder(items, next, activeCategory, groups))
                  }
                  renderItem={(item) => (
                    <LauncherTile
                      item={item}
                      index={0}
                      editing={editing && !searching}
                      onPress={() => (editing ? openEdit(item) : handleLaunch(item))}
                      onLongPress={() => {
                        if (!searching) setEditing(true);
                      }}
                      onRemove={() => removeItem(item.id)}
                      feedback={launchFeedback?.id === item.id ? launchFeedback.result : null}
                      onFeedbackDone={clearLaunchFeedback}
                    />
                  )}
                />
              )}
              {searching ? null : (
                <SceneTiles
                  scenes={scenes}
                  items={items}
                  busySceneId={runningSceneId}
                  columns={columns}
                  centered={gridData.length === 0}
                  onRun={handleRunScene}
                  onEdit={openSceneEditor}
                  onNew={() => openSceneEditor(null)}
                />
              )}
            </ScrollView>
          )}

          {controlsOpen && !searchOpen ? null : (
            <RunningCard
              running={runningItems}
              canManage={status === 'connected' && controls.runningManage !== null}
              onPress={() => setShowRunning(true)}
            />
          )}
        </View>
      )}
      {offline && !stateView ? (
        <Text style={[styles.offlineFootnote, landscape && styles.offlineFootnoteLandscape]}>
          Tiles unlock when you reconnect
        </Text>
      ) : null}

      {stateView ? null : (
        <BottomBar
          actions={[
            {
              key: 'home',
              label: 'Home',
              icon: 'home-outline',
              active: true,
              onPress: () => undefined
            },
            { key: 'apps', label: 'Add apps', icon: 'grid-outline', onPress: openAdd },
            {
              key: 'security',
              label: 'Security and pairing',
              icon: 'shield-checkmark-outline',
              onPress: () => setShowSecurityModal(true)
            },
            {
              key: 'theme',
              label: scheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
              icon: scheme === 'dark' ? 'sunny-outline' : 'moon-outline',
              onPress: toggleTheme
            }
          ]}
        />
      )}

      <RunningAppsModal
        visible={showRunning}
        onClose={() => setShowRunning(false)}
        launcherRunning={runningItems}
        iconFor={iconForRunning}
      />

      <AppPickerModal
        visible={showPicker}
        apps={apps}
        loading={appsLoading}
        iconsLoading={iconsLoading}
        iconsTotal={iconsTotal}
        error={appsError}
        addedIds={addedIds}
        runningIds={runningIds}
        closeOnSelect={false}
        groups={groups}
        targetGroupId={targetGroupId}
        onTargetGroupChange={setPickerGroupId}
        addedGroupIds={addedGroupIds}
        onRemove={(app) => removeItem(app.id)}
        onCreateCustom={openCustom}
        onClose={() => setShowPicker(false)}
        onRefresh={() => requestApps(true, true)}
        onSelect={(app) =>
          upsertItem({
            id: app.id,
            name: app.name,
            kind: 'app',
            target: app.target,
            icon: app.icon?.dataUri ? { type: 'image', uri: app.icon.dataUri } : defaultAutoIcon,
            category: targetGroupId
          })
        }
      />

      <AddEditModal
        visible={showModal}
        initialItem={editingItem}
        onClose={() => setShowModal(false)}
        onSave={(item) => {
          if (editingItem) {
            updateItem(item);
          } else {
            upsertItem(item);
          }
        }}
        onDelete={(item) => {
          removeItem(item.id);
          setShowModal(false);
        }}
      />

      <SceneEditorModal
        visible={showSceneEditor}
        items={items}
        onClose={() => setShowSceneEditor(false)}
        scene={editingScene}
        onSave={(draft) => (editingScene ? updateScene(editingScene.id, draft) : addScene(draft))}
        onDelete={confirmRemoveScene}
      />

      <ManageGroupsModal
        visible={showGroups}
        groups={groups}
        items={items}
        onClose={() => setShowGroups(false)}
        onAdd={addGroup}
        onRename={renameGroup}
        onRemove={removeGroup}
        onMove={moveGroup}
      />
      <SecuritySettingsModal
        visible={showSecurityModal}
        pc={activePc}
        isConnected={status === 'connected'}
        isRevoked={isRevoked}
        tlsPinMismatch={tlsErrorCode === 'CERTIFICATE_PIN_MISMATCH'}
        onClose={() => setShowSecurityModal(false)}
        onRepair={() => {
          setShowSecurityModal(false);
          navigation.replace('Connection');
        }}
        onRename={renamePc}
        onForget={async (pcId) => {
          const removed = await forgetPc(pcId);
          if (removed) navigation.replace('Connection');
          return removed;
        }}
      />
    </LinearGradient>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    container: {
      flex: 1
    },
    orb: {
      position: 'absolute',
      width: 240,
      height: 240,
      borderRadius: 120,
      backgroundColor: colors.glassStrong,
      top: -80,
      left: -60
    },
    orbAccent: {
      position: 'absolute',
      width: 200,
      height: 200,
      borderRadius: 100,
      backgroundColor: colors.glass,
      bottom: -60,
      right: -40
    },
    header: {
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between'
    },
    headerLandscape: {
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm,
      gap: spacing.sm
    },
    headerTabs: {
      flex: 2
    },
    inHeader: {
      marginHorizontal: 0,
      marginBottom: 0
    },
    pcPillLandscape: {
      flex: 1,
      maxWidth: 260,
      marginRight: 0
    },
    offlineFootnoteLandscape: {
      marginBottom: spacing.sm
    },
    headerActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm
    },
    themeToggle: {
      height: 36,
      width: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    searchButton: {
      height: 44,
      width: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      ...neuRaisedStyle(colors)
    },
    searchField: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginHorizontal: spacing.md,
      marginBottom: spacing.md,
      paddingHorizontal: spacing.md,
      minHeight: 44,
      borderRadius: radius.pill,
      ...neuInsetStyle(colors)
    },
    searchInput: {
      flex: 1,
      ...typography.body,
      color: colors.textPrimary,
      paddingVertical: spacing.xs
    },
    content: {
      flex: 1
    },
    contentOffline: {
      opacity: 0.45
    },
    offlineFootnote: {
      ...typography.caption,
      textAlign: 'center',
      color: colors.textSecondary,
      marginBottom: 96
    },
    tabs: {
      flexDirection: 'row',
      marginHorizontal: spacing.md,
      marginBottom: spacing.md,
      padding: 4,
      borderRadius: radius.pill,
      ...neuInsetStyle(colors)
    },
    tabsContent: {
      flexGrow: 1
    },
    manageGroups: {
      width: 32,
      alignItems: 'center',
      justifyContent: 'center'
    },
    tab: {
      flexGrow: 1,
      minWidth: 72,
      paddingHorizontal: spacing.sm,
      alignItems: 'center',
      paddingVertical: spacing.xs,
      borderRadius: radius.pill
    },
    tabPill: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      left: 0,
      borderRadius: radius.pill,
      backgroundColor: colors.accent
    },
    tabText: {
      ...typography.label
    },
    pcPill: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginRight: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      minHeight: 44,
      borderRadius: radius.pill,
      ...neuRaisedStyle(colors)
    },
    pcText: { flex: 1, minWidth: 0 },
    // An inset badge sits in the pill, so the pill gives it room instead of its right padding.
    pcPillWithBadge: {
      paddingRight: spacing.xxs,
      paddingVertical: spacing.xxs
    },
    pcPillLandscapeWithBadge: { maxWidth: 320 },
    pcName: {
      ...typography.subtitle,
      color: colors.textPrimary
    },
    pcMeta: {
      ...typography.caption,
      color: colors.textSecondary
    },
    subtitle: {
      ...typography.body,
      color: colors.textSecondary
    },
    disconnectedBanner: {
      marginHorizontal: spacing.xl,
      marginBottom: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.warning,
      backgroundColor: 'rgba(246, 196, 83, 0.12)',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm
    },
    disconnectedText: {
      ...typography.body,
      color: colors.textPrimary,
      flex: 1
    },
    disconnectedLink: {
      ...typography.label,
      color: colors.accentWarm
    },
    list: {
      paddingHorizontal: spacing.md,
      paddingBottom: 110
    },
    listLandscape: {
      paddingBottom: spacing.md
    },
    editBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm
    },
    editHint: {
      ...typography.caption,
      color: colors.textSecondary
    },
    doneButton: {
      paddingHorizontal: spacing.md,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.accent
    },
    doneText: {
      ...typography.label,
      color: colors.onAccent
    },
    emptyState: {
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.xl,
      paddingBottom: spacing.sm,
      alignItems: 'center'
    },
    emptyTitle: {
      ...typography.subtitle,
      color: colors.textPrimary,
      marginBottom: spacing.sm
    },
    disconnectedHint: {
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.sm,
      color: colors.warning,
      ...typography.body
    }
  });

export default LauncherScreen;
