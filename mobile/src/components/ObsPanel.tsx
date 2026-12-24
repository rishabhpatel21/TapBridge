import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { useObsPanel } from '../hooks/useObsPanel';
import { useAppActive } from '../hooks/useAppActive';
import { useObsKeepAwake } from '../hooks/useObsKeepAwake';
import { useObsOptions } from '../hooks/useObsOptions';
import { useConnectionContext } from '../state/ConnectionContext';
import { type ObsAction, type ObsUnavailableReason, hasMixer } from '../services/obsState';
import { allScenesHidden, shouldKeepAwake, visibleScenes } from '../services/obsOptions';
import {
  UNSUPPORTED_COPY,
  WRONG_PASSWORD_HINT,
  describeObsReason,
  formatDuration,
  isPending,
  micOf,
  needsConfirm,
  runningMs,
  shouldCloseConfirm,
  streamConfirmCopy,
  unavailableIcon,
  type UnavailableIcon
} from '../services/obsPanel';
import { NeuView } from './NeuView';
import { FadeThrough } from './FadeThrough';
import { LottieMoment } from './LottieMoment';
import { SlideBanner } from './SlideBanner';
import { ObsConfirmSheet } from './ObsConfirmSheet';
import { ObsAudioSheet } from './ObsAudioSheet';
import { ObsOptionsSheet } from './ObsOptionsSheet';

const BIG_BUTTON_HEIGHT = 76;
/** Below this width two big buttons stack instead of squeezing side by side. */
const BIG_MIN_WIDTH = 140;
const SCENE_HEIGHT = 44;
const TILE_HEIGHT = 68;
const STATUS_HEIGHT = 60;
const OPTIONS_BUTTON_SIZE = 44;
const ALL_HIDDEN_TEXT = 'All scenes are hidden on this phone.';
const PILL_HEIGHT = 48;
const PILL_BADGE_SIZE = 28;
const DOT_SIZE = 10;
const PENDING_OPACITY = 0.6;
const TILE_MIN_FONT_SCALE = 0.75;
const DISABLED_OPACITY = 0.45;
const REPLAY_HINT = 'Start the replay buffer in OBS to save replays.';

type Props = {
  /** The Media/OBS switch. It sits at the top, or at the top of the left column in landscape. */
  switcher: React.ReactNode;
  landscape: boolean;
};

export const ObsPanel = ({ switcher, landscape }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const panel = useObsPanel();
  const { view, ui, now, act } = panel;
  const live = view.kind === 'live' ? view.state : null;
  const { activePc } = useConnectionContext();
  const appActive = useAppActive();
  const obsOptions = useObsOptions(activePc?.pcId);
  const [audioOpen, setAudioOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);

  // The screen stays on while this panel is open, the app is in front and the option is on.
  useObsKeepAwake(
    shouldKeepAwake({ panelOpen: true, appActive, enabled: obsOptions.options.keepScreenOn })
  );

  // The sheets belong to a live OBS: close them when the connection drops or OBS stops, or when
  // the PC turns out not to have a mixer, so no hidden layer is left over the screen.
  const isLive = live !== null;
  const mixerAvailable = live !== null && hasMixer(live);
  useEffect(() => {
    if (!panel.connected || !isLive) {
      setAudioOpen(false);
      setOptionsOpen(false);
    } else if (!mixerAvailable) setAudioOpen(false);
  }, [panel.connected, isLive, mixerAvailable]);

  /** Whether the stream was on when the sheet opened, or null while it is closed. */
  const [confirming, setConfirming] = useState<boolean | null>(null);
  useEffect(() => {
    if (confirming !== null && shouldCloseConfirm(confirming, live, panel.connected)) {
      setConfirming(null);
    }
  }, [confirming, live, panel.connected]);

  const press = (action: ObsAction, target?: string) => {
    if (needsConfirm(action, live)) setConfirming(live?.streaming ?? false);
    else act(action, target);
  };
  const confirmStream = () => {
    setConfirming(null);
    act('stream.toggle');
  };

  const busy = (action: ObsAction) => isPending(ui, action, now);

  /** Errors stay at the top, where they always were. */
  const errorNotice = (
    <SlideBanner visible={ui.notice?.kind === 'error'}>
      {ui.notice?.kind === 'error' ? (
        <View
          style={[styles.notice, styles.noticeError]}
          accessibilityLiveRegion="polite"
          accessibilityRole="alert"
        >
          <Text style={[styles.noticeText, styles.noticeErrorText]}>{ui.notice.text}</Text>
        </View>
      ) : null}
    </SlideBanner>
  );

  /** Good news sits below the buttons, so it never pushes them down. */
  const successNotice = (
    <SlideBanner visible={Boolean(ui.notice) && ui.notice?.kind !== 'error'}>
      {ui.notice && ui.notice.kind !== 'error' ? (
        <View accessibilityLiveRegion="polite">
          <NeuView radius={radius.pill} style={styles.pill}>
            <View style={styles.pillBadge}>
              <Ionicons name="checkmark" size={18} color={colors.onAccent} />
            </View>
            <Text style={styles.pillText} numberOfLines={1}>
              {ui.notice.text}
            </Text>
          </NeuView>
        </View>
      ) : null}
    </SlideBanner>
  );

  const unavailableGlyph = (kind: UnavailableIcon) => {
    const color = colors.textSecondary;
    if (kind === 'lock') return <Ionicons name="lock-closed" size={28} color={color} />;
    if (kind === 'monitor')
      return <MaterialCommunityIcons name="monitor" size={28} color={color} />;
    return <MaterialCommunityIcons name="power-plug-off" size={28} color={color} />;
  };

  const shell = (children: React.ReactNode) => <View style={styles.root}>{children}</View>;

  if (view.kind === 'loading') {
    return shell(
      <>
        {switcher}
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.accentStrong} />
          <Text style={styles.caption}>Checking OBS…</Text>
        </View>
      </>
    );
  }

  if (view.kind === 'unsupported' || view.kind === 'unavailable') {
    const copy = view.kind === 'unsupported' ? UNSUPPORTED_COPY : describeObsReason(view.reason);
    const reason: ObsUnavailableReason | null = view.kind === 'unavailable' ? view.reason : null;
    return shell(
      <>
        <View style={landscape ? styles.halfWidth : undefined}>{switcher}</View>
        {errorNotice}
        {successNotice}
        <NeuView
          radius={radius.xl}
          style={[styles.unavailable, landscape && styles.unavailableRow]}
        >
          <NeuView variant="inset" radius={WELL_SIZE / 2} style={styles.well}>
            {reason === 'not_running' ? (
              <LottieMoment
                name="empty-obs"
                size={OBS_ART_SIZE}
                tints={{ accent: colors.textSecondary, danger: colors.danger }}
                fallback={unavailableGlyph(unavailableIcon(view))}
              />
            ) : (
              unavailableGlyph(unavailableIcon(view))
            )}
          </NeuView>
          <View style={[styles.unavailableText, landscape && styles.unavailableTextRow]}>
            <Text
              style={[styles.unavailableTitle, landscape && styles.leftAligned]}
              accessibilityRole="header"
            >
              {copy.title}
            </Text>
            <Text style={[styles.unavailableBody, landscape && styles.leftAligned]}>
              {copy.body}
            </Text>
            <Pressable
              style={[styles.retry, panel.retrying && { opacity: PENDING_OPACITY }]}
              onPress={panel.tryAgain}
              disabled={panel.retrying}
              accessibilityRole="button"
              accessibilityLabel="Try again"
              accessibilityState={{ busy: panel.retrying, disabled: panel.retrying }}
            >
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
            {reason === 'not_running' ? (
              <Text style={[styles.hint, landscape && styles.leftAligned]}>
                {WRONG_PASSWORD_HINT}
              </Text>
            ) : null}
          </View>
        </NeuView>
      </>
    );
  }

  const state = view.state;
  const streamMs = runningMs({
    reportedMs: state.streamMs,
    receivedAt: panel.receivedAt,
    now,
    active: state.streaming
  });
  const recordMs = runningMs({
    reportedMs: state.recordMs,
    receivedAt: panel.receivedAt,
    now,
    active: state.recording,
    paused: state.recordPaused
  });

  const status = (
    <NeuView radius={radius.lg} style={styles.status}>
      <View style={[styles.dot, { backgroundColor: colors.success }]} />
      <View style={styles.statusText}>
        <Text style={styles.statusTitle}>OBS Studio</Text>
        <Text style={styles.caption} numberOfLines={1}>
          {state.currentScene ? `Connected · Scene: ${state.currentScene}` : 'Connected'}
        </Text>
      </View>
      <NeuView radius={OPTIONS_BUTTON_SIZE / 2}>
        <Pressable
          style={styles.optionsButton}
          onPress={() => setOptionsOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="OBS options"
        >
          <Ionicons name="options-outline" size={18} color={colors.textPrimary} />
        </Pressable>
      </NeuView>
    </NeuView>
  );

  const bigButton = (props: {
    action: ObsAction;
    on: boolean;
    /** Only a live stream fills the button; a recording keeps the raised surface. */
    filled: boolean;
    icon: React.ComponentProps<typeof Ionicons>['name'];
    title: string;
    sub: string;
    label: string;
  }) => {
    const pending = busy(props.action);
    const fg = props.filled ? colors.onAccent : colors.textPrimary;
    const subColor = props.filled ? colors.onAccent : colors.textSecondary;
    return (
      <NeuView
        radius={radius.lg}
        containerStyle={styles.bigWrap}
        style={[styles.bigSurface, props.filled && styles.onSurface, pending && styles.pending]}
      >
        <Pressable
          style={styles.big}
          onPress={() => press(props.action)}
          disabled={pending}
          accessibilityRole="button"
          accessibilityLabel={props.label}
          accessibilityState={{ selected: props.on, busy: pending, disabled: pending }}
        >
          <FadeThrough contentKey={props.on ? 'on' : 'off'} style={styles.bigInner}>
            <Ionicons
              name={props.icon}
              size={28}
              color={props.filled ? colors.onAccent : colors.danger}
            />
            <View style={styles.bigText}>
              <Text style={[styles.bigTitle, { color: fg }]} numberOfLines={1}>
                {props.title}
              </Text>
              <Text style={[styles.bigSub, { color: subColor }]} numberOfLines={1}>
                {props.sub}
              </Text>
            </View>
          </FadeThrough>
        </Pressable>
      </NeuView>
    );
  };

  const bigButtons = (
    <View style={styles.bigRow}>
      {bigButton({
        action: 'stream.toggle',
        on: state.streaming,
        filled: state.streaming,
        icon: 'radio',
        title: state.streaming ? 'LIVE' : 'Go live',
        sub: state.streaming ? formatDuration(streamMs) : 'Stream is off',
        label: state.streaming ? 'End stream' : 'Go live'
      })}
      {bigButton({
        action: 'record.toggle',
        on: state.recording,
        filled: false,
        icon: 'radio-button-on',
        title: state.recording ? 'Recording' : 'Record',
        sub: !state.recording
          ? 'Stopped'
          : state.recordPaused
            ? 'Paused'
            : formatDuration(recordMs),
        label: state.recording ? 'Stop recording' : 'Start recording'
      })}
    </View>
  );

  const shownScenes = visibleScenes(state.scenes, obsOptions.hidden, state.currentScene);
  const everySceneHidden = allScenesHidden(state.scenes, shownScenes);

  const scenes =
    state.scenes.length > 0 ? (
      <View style={styles.section}>
        <Text style={styles.sectionLabel}>SCENES</Text>
        {everySceneHidden ? (
          <View style={styles.allHidden}>
            <Text style={styles.caption}>{ALL_HIDDEN_TEXT}</Text>
            <Pressable
              style={styles.showScenes}
              onPress={() => setOptionsOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Show scenes"
            >
              <Text style={styles.showScenesText}>Show scenes</Text>
            </Pressable>
          </View>
        ) : null}
        <View style={styles.grid}>
          {shownScenes.map((scene) => {
            const current = scene === state.currentScene;
            const pending = busy('scene.set') && ui.pending['scene.set']?.target === scene;
            const blocked = busy('scene.set');
            return (
              <NeuView
                key={scene}
                radius={radius.md}
                containerStyle={styles.sceneWrap}
                style={[
                  styles.sceneSurface,
                  current && styles.onSurface,
                  pending && styles.pending
                ]}
              >
                <Pressable
                  style={styles.scene}
                  onPress={() => !current && press('scene.set', scene)}
                  disabled={blocked}
                  accessibilityRole="button"
                  accessibilityLabel={`Scene ${scene}`}
                  accessibilityState={{ selected: current, busy: pending, disabled: blocked }}
                >
                  <Text
                    style={[styles.sceneText, current && { color: colors.onAccent }]}
                    numberOfLines={1}
                    ellipsizeMode="tail"
                  >
                    {scene}
                  </Text>
                </Pressable>
              </NeuView>
            );
          })}
        </View>
      </View>
    ) : null;

  const mic = micOf(state);
  const micOn = mic !== null && !mic.muted;
  const replayReady = state.replayBuffer === true;
  const camOn = state.virtualCam === true;

  const mixer = hasMixer(state);

  const tile = (props: {
    /** Without an action the tile only opens something on the phone. */
    action?: ObsAction;
    onPress?: () => void;
    target?: string;
    icon: (color: string) => React.ReactNode;
    text: string;
    label: string;
    value?: string;
    on: boolean;
    disabled: boolean;
  }) => {
    const pending = props.action ? busy(props.action) : false;
    const blocked = props.disabled || pending;
    const fg = props.on ? colors.onAccent : colors.textPrimary;
    return (
      <NeuView
        radius={radius.lg}
        containerStyle={styles.tileWrap}
        style={[
          styles.tileSurface,
          props.on && styles.onSurface,
          props.disabled && styles.disabled,
          pending && styles.pending
        ]}
      >
        <Pressable
          style={[styles.tile, mixer && styles.tileCompact]}
          onPress={() => (props.action ? press(props.action, props.target) : props.onPress?.())}
          disabled={blocked}
          accessibilityRole="button"
          accessibilityLabel={props.label}
          accessibilityValue={props.value ? { text: props.value } : undefined}
          accessibilityState={{ selected: props.on, busy: pending, disabled: blocked }}
        >
          {props.icon(fg)}
          <Text
            style={[styles.tileText, mixer && styles.tileTextCompact, { color: fg }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={TILE_MIN_FONT_SCALE}
          >
            {props.text}
          </Text>
        </Pressable>
      </NeuView>
    );
  };

  const tiles = (
    <View style={styles.section}>
      <View style={mixer ? styles.tileRow : styles.row}>
        {tile({
          action: 'mic.toggle',
          target: mic?.name,
          icon: (color) => <Ionicons name={micOn ? 'mic' : 'mic-off'} size={22} color={color} />,
          text: mic ? (micOn ? 'Mic · On' : 'Mic · Muted') : 'No mic',
          label: 'Microphone',
          value: mic ? (micOn ? 'On' : 'Muted') : 'No microphone',
          on: micOn,
          disabled: mic === null
        })}
        {mixer
          ? tile({
              onPress: () => setAudioOpen(true),
              icon: (color) => <Ionicons name="volume-high" size={22} color={color} />,
              text: 'Audio',
              label: 'Audio mixer',
              on: false,
              disabled: false
            })
          : null}
        {tile({
          action: 'replay.save',
          icon: (color) => <MaterialCommunityIcons name="restore" size={22} color={color} />,
          text: 'Save replay',
          label: 'Save replay',
          on: false,
          disabled: !replayReady
        })}
        {tile({
          action: 'virtualcam.toggle',
          icon: (color) => (
            <Ionicons name={camOn ? 'videocam' : 'videocam-off'} size={22} color={color} />
          ),
          text: state.virtualCam === null ? 'Camera' : camOn ? 'Camera · On' : 'Camera · Off',
          label: 'Virtual camera',
          value: state.virtualCam === null ? 'Unavailable' : camOn ? 'On' : 'Off',
          on: camOn,
          disabled: state.virtualCam === null
        })}
      </View>
      {replayReady ? null : <Text style={styles.caption}>{REPLAY_HINT}</Text>}
    </View>
  );

  const sheet = (
    <>
      <ObsConfirmSheet
        copy={confirming === null ? null : streamConfirmCopy(state)}
        onCancel={() => setConfirming(null)}
        onConfirm={confirmStream}
      />
      {mixer ? (
        <ObsAudioSheet
          visible={audioOpen}
          state={live}
          muteBusy={busy('mic.toggle')}
          error={ui.notice?.kind === 'error' ? ui.notice.text : null}
          onClose={() => setAudioOpen(false)}
          onMute={(input) => act('mic.toggle', input)}
          onVolume={panel.setVolume}
        />
      ) : null}
      <ObsOptionsSheet
        visible={optionsOpen}
        scenes={live ? live.scenes : null}
        hidden={obsOptions.hidden}
        keepScreenOn={obsOptions.options.keepScreenOn}
        onClose={() => setOptionsOpen(false)}
        onKeepScreenOn={obsOptions.setKeepScreenOn}
        onSceneHidden={obsOptions.setSceneHidden}
      />
    </>
  );

  if (landscape) {
    return shell(
      <>
        {errorNotice}
        <View style={styles.columns}>
          <View style={styles.column}>
            {switcher}
            {status}
            {bigButtons}
            {successNotice}
          </View>
          <View style={styles.column}>
            {scenes}
            {tiles}
          </View>
        </View>
        {sheet}
      </>
    );
  }

  return shell(
    <>
      {switcher}
      {errorNotice}
      {status}
      {bigButtons}
      {scenes}
      {tiles}
      {successNotice}
      {sheet}
    </>
  );
};

const WELL_SIZE = 56;
const OBS_ART_SIZE = 44;

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    root: { gap: spacing.lg },
    halfWidth: { width: '50%' },
    row: { flexDirection: 'row', gap: spacing.md },
    tileRow: { flexDirection: 'row', gap: spacing.xs },
    bigRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
    columns: { flexDirection: 'row', gap: spacing.lg },
    column: { flex: 1, gap: spacing.lg },
    section: { gap: spacing.sm },
    sectionLabel: { ...typography.caption, color: colors.textSecondary, letterSpacing: 1 },
    caption: { ...typography.caption, color: colors.textSecondary },
    loading: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
    notice: { padding: spacing.sm, borderRadius: radius.md, borderWidth: 1 },
    noticeError: { borderColor: colors.danger, backgroundColor: colors.bgElevated },
    noticeText: { ...typography.caption, color: colors.textPrimary },
    noticeErrorText: { color: colors.danger },
    pill: {
      minHeight: PILL_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.sm
    },
    pillBadge: {
      width: PILL_BADGE_SIZE,
      height: PILL_BADGE_SIZE,
      borderRadius: PILL_BADGE_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent
    },
    pillText: { ...typography.subtitle, color: colors.textPrimary, flexShrink: 1 },
    status: {
      minHeight: STATUS_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.md
    },
    dot: { width: DOT_SIZE, height: DOT_SIZE, borderRadius: DOT_SIZE / 2 },
    statusText: { flex: 1, gap: 2 },
    statusTitle: { ...typography.subtitle, color: colors.textPrimary },
    bigWrap: { flexGrow: 1, flexBasis: BIG_MIN_WIDTH, minWidth: BIG_MIN_WIDTH },
    bigSurface: { alignSelf: 'stretch' },
    onSurface: { backgroundColor: colors.accent },
    pending: { opacity: PENDING_OPACITY },
    disabled: { opacity: DISABLED_OPACITY },
    big: {
      minHeight: BIG_BUTTON_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md
    },
    bigInner: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    bigText: { flex: 1, gap: 2 },
    bigTitle: { ...typography.subtitle },
    bigSub: { ...typography.caption },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      rowGap: spacing.sm
    },
    sceneWrap: { width: '48.5%' },
    sceneSurface: { alignSelf: 'stretch' },
    scene: {
      minHeight: SCENE_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.md
    },
    sceneText: { ...typography.label, color: colors.textPrimary, textAlign: 'center' },
    tileWrap: { flex: 1 },
    tileSurface: { alignSelf: 'stretch' },
    tile: {
      minHeight: TILE_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.xs
    },
    // Four tiles share the width, so their text gets a little smaller to fit at 360dp.
    tileCompact: { paddingHorizontal: 2 },
    tileTextCompact: { fontSize: 11 },
    tileText: { ...typography.label, letterSpacing: 0, textAlign: 'center' },
    optionsButton: {
      width: OPTIONS_BUTTON_SIZE,
      height: OPTIONS_BUTTON_SIZE,
      alignItems: 'center',
      justifyContent: 'center'
    },
    allHidden: { gap: spacing.sm, alignItems: 'flex-start' },
    showScenes: {
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      borderRadius: radius.pill,
      backgroundColor: colors.accent
    },
    showScenesText: { ...typography.subtitle, color: colors.onAccent },
    unavailable: { alignItems: 'center', gap: spacing.md, padding: spacing.lg },
    unavailableRow: { flexDirection: 'row', alignItems: 'center' },
    well: { width: WELL_SIZE, height: WELL_SIZE, alignItems: 'center', justifyContent: 'center' },
    unavailableText: { alignItems: 'center', gap: spacing.sm },
    unavailableTextRow: { flex: 1, alignItems: 'flex-start' },
    leftAligned: { textAlign: 'left' },
    unavailableTitle: { ...typography.title, color: colors.textPrimary, textAlign: 'center' },
    unavailableBody: { ...typography.body, color: colors.textSecondary, textAlign: 'center' },
    retry: {
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      borderRadius: radius.pill,
      backgroundColor: colors.accent
    },
    retryText: { ...typography.subtitle, color: colors.onAccent },
    hint: { ...typography.caption, color: colors.textSecondary, textAlign: 'center' }
  });
