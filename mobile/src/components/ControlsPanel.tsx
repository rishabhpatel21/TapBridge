import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useConnectionContext } from '../state/ConnectionContext';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { isGroupEnabled } from '../services/controlsState';
import {
  ALL_PLAYERS_ID,
  allPlayersCommands,
  currentPlayer,
  describeTrack,
  nextCommandFor,
  playPauseIcon,
  withTogglePlayPause
} from '../services/mediaPlayers';
import type { MediaPlayer } from '../types/ws';
import type { ControlGroup } from '../services/controlsState';
import type { SystemAction } from '../services/systemActions';
import { PowerConfirmSheet } from './PowerConfirmSheet';
import { ObsPanel } from './ObsPanel';
import { ControlsSection, SectionSwitch } from './SectionSwitch';
import { VolumeSlider } from './VolumeSlider';
import { NeuView } from './NeuView';
import { MediaProgress } from './MediaProgress';
import { LyricsView } from './LyricsView';
import { ToggleSwitch } from './ToggleSwitch';
import { useLyrics, useLyricsEnabled } from '../hooks/useLyrics';
import { trackForLyrics } from '../services/lyrics';
import { PlayPauseMorph } from './PlayPauseMorph';
import { useScreenLayout } from '../hooks/useScreenLayout';

type PowerAction = 'system.lock' | 'system.sleep';

/** Asks Controls to show a section. A new `nonce` asks again, also when it is already open. */
export type ControlsRequest = { section: ControlsSection; nonce: number };

const LANDSCAPE_MIN_WIDTH = 640;
const MEDIA_POLL_INTERVAL_MS = 3000;
/** While the PC pushes changes the poll is only a safety net against a missed message. */
const MEDIA_PUSH_HEARTBEAT_MS = 15_000;

const GROUP_OFF_COPY: Record<ControlGroup, string> = {
  media: 'Media controls are turned off on this PC.',
  volume: 'Volume controls are turned off on this PC.',
  power: 'Turned off on this PC. Turn on Lock and sleep in TapBridge settings on your PC.'
};

type PanelProps = {
  request?: ControlsRequest | null;
  /** Called once the request has been applied, so a later normal open starts on Media. */
  onRequestHandled?: () => void;
  /** Reports the section on screen, so the screen knows whether the OBS panel is polling. */
  onSectionChange?: (section: ControlsSection) => void;
};

export const ControlsPanel = ({
  request = null,
  onRequestHandled,
  onSectionChange
}: PanelProps) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const layout = useScreenLayout();
  // Tablets follow the shared orientation rule (one wide column in portrait, two in landscape);
  // phones keep their own width test.
  const landscape = layout.tablet ? layout.landscape : width >= LANDSCAPE_MIN_WIDTH;
  const columnStyle = useMemo(
    () => (layout.tablet ? { maxWidth: layout.contentMaxWidth } : null),
    [layout.tablet, layout.contentMaxWidth]
  );
  const {
    controls,
    requestControls,
    requestMediaPlayers,
    subscribeMedia,
    unsubscribeMedia,
    controlMediaPlayer,
    seekMediaPlayer,
    sendSystemAction,
    setVolumeLevel,
    activePc,
    status
  } = useConnectionContext();
  const [pendingPower, setPendingPower] = useState<PowerAction | null>(null);
  const [section, setSection] = useState<ControlsSection>(request?.section ?? 'media');
  const handledRef = useRef(onRequestHandled);
  handledRef.current = onRequestHandled;
  useEffect(() => {
    if (!request) return;
    setSection(request.section);
    handledRef.current?.();
  }, [request]);
  const sectionChangeRef = useRef(onSectionChange);
  sectionChangeRef.current = onSectionChange;
  useEffect(() => {
    sectionChangeRef.current?.(section);
  }, [section]);

  useEffect(() => {
    if (status === 'connected') requestControls();
  }, [status, requestControls]);

  const mediaOn = isGroupEnabled(controls.enabled, 'media');

  const pushOn = controls.mediaPush;
  // A PC that can push gets a subscription while the Media tab is open; one that cannot (an
  // older PC app) is polled every few seconds as before.
  useEffect(() => {
    if (status !== 'connected' || !mediaOn || section !== 'media' || !pushOn) return undefined;
    subscribeMedia();
    return () => {
      unsubscribeMedia();
    };
  }, [status, mediaOn, section, pushOn, subscribeMedia, unsubscribeMedia]);

  useEffect(() => {
    if (status !== 'connected' || !mediaOn || section !== 'media') return undefined;
    const timer = setInterval(
      requestMediaPlayers,
      pushOn ? MEDIA_PUSH_HEARTBEAT_MS : MEDIA_POLL_INTERVAL_MS
    );
    return () => clearInterval(timer);
  }, [status, mediaOn, section, pushOn, requestMediaPlayers]);
  const volumeOn = isGroupEnabled(controls.enabled, 'volume');
  const powerOn = isGroupEnabled(controls.enabled, 'power');
  const level = controls.volume?.level ?? null;
  const muted = controls.volume?.muted === true;

  const press = (action: SystemAction) => () => {
    sendSystemAction(action);
  };

  const confirmPower = (action: PowerAction) => {
    setPendingPower(null);
    sendSystemAction(action);
  };

  // A guess shown between a play/pause tap and the PC's answer. Any real list replaces it.
  const [guess, setGuess] = useState<MediaPlayer[] | null>(null);
  useEffect(() => setGuess(null), [controls.players]);
  const shownPlayers = guess ?? controls.players;
  const players = shownPlayers ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const allSelected = selectedId === ALL_PLAYERS_ID && players.length > 1;
  const main =
    (allSelected ? null : players.find((player) => player.id === selectedId)) ??
    currentPlayer(shownPlayers);
  // Lyrics are looked up only for the song playing now, while this tab is open and the switch is on.
  const [lyricsOn, setLyricsOn] = useLyricsEnabled();
  const lyricsTrack =
    lyricsOn && mediaOn && status === 'connected' && section === 'media' && main
      ? trackForLyrics(main)
      : null;
  const lyrics = useLyrics(lyricsTrack);
  const mainCommand = (command: 'previous' | 'next' | 'play_pause') => () => {
    if (allSelected && command === 'play_pause') {
      setGuess(
        withTogglePlayPause(
          players,
          allPlayersCommands(players).map((step) => step.id)
        )
      );
      allPlayersCommands(players).forEach((step) => controlMediaPlayer(step.id, step.command));
    } else if (main) {
      if (command === 'play_pause') setGuess(withTogglePlayPause(players, [main.id]));
      controlMediaPlayer(main.id, command);
    } else sendSystemAction(`media.${command}` as SystemAction);
  };

  const stateLabel = main ? `${main.app} · ${main.state}`.toUpperCase() : 'NOTHING PLAYING';

  const transportButton = (
    icon: 'play-skip-back' | 'play-skip-forward',
    command: 'previous' | 'next',
    label: string
  ) => (
    <NeuView radius={TRANSPORT_SIZE / 2}>
      <Pressable
        style={styles.roundButton}
        onPress={mainCommand(command)}
        disabled={!mediaOn}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Ionicons name={icon} size={22} color={colors.textPrimary} />
      </Pressable>
    </NeuView>
  );

  const media = (
    <NeuView radius={radius.xl} style={[styles.card, !mediaOn && styles.dim]}>
      <View style={styles.nowPlaying}>
        <NeuView variant="inset" radius={radius.md} style={styles.art}>
          {main?.artwork ? (
            <Image
              source={{ uri: main.artwork }}
              style={styles.artImage}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <Ionicons name="musical-notes" size={32} color={colors.accentStrong} />
          )}
        </NeuView>
        <View style={styles.playerText}>
          <Text style={styles.stateLabel} numberOfLines={1}>
            {stateLabel}
          </Text>
          <Text style={styles.title} numberOfLines={1}>
            {main ? describeTrack(main) || main.app : 'Open a player on your PC'}
          </Text>
          {main ? (
            <Text style={styles.artist} numberOfLines={1}>
              {main.app}
            </Text>
          ) : null}
        </View>
      </View>
      {main ? (
        <MediaProgress
          player={main}
          onSeek={(positionSec) => seekMediaPlayer(main.id, positionSec)}
        />
      ) : null}
      {main && lyricsTrack && lyrics ? <LyricsView player={main} lines={lyrics} /> : null}
      {main ? (
        <Pressable
          style={styles.lyricsRow}
          onPress={() => setLyricsOn(!lyricsOn)}
          accessibilityRole="switch"
          accessibilityState={{ checked: lyricsOn }}
          accessibilityLabel="Synced lyrics"
        >
          <View style={styles.lyricsText}>
            <Text style={styles.lyricsLabel}>Synced lyrics</Text>
            <Text style={styles.lyricsNote}>
              {lyricsOn ? 'Looks up the playing song on lrclib.net' : 'Off'}
            </Text>
          </View>
          <ToggleSwitch on={lyricsOn} />
        </Pressable>
      ) : null}
      <View style={styles.mediaRow}>
        {transportButton('play-skip-back', 'previous', 'Previous track')}
        <NeuView radius={PLAY_SIZE / 2}>
          <Pressable
            style={[styles.playButton]}
            onPress={mainCommand('play_pause')}
            disabled={!mediaOn}
            accessibilityRole="button"
            accessibilityLabel={playPauseIcon(main) === 'pause' ? 'Pause' : 'Play'}
          >
            <PlayPauseMorph
              showsPause={playPauseIcon(main) === 'pause'}
              size={28}
              color={colors.onAccent}
            />
          </Pressable>
        </NeuView>
        {transportButton('play-skip-forward', 'next', 'Next track')}
      </View>
      {mediaOn && players.length > 1 ? (
        <View style={styles.controlling}>
          <Text style={styles.section}>CONTROLLING</Text>
          <View style={styles.chipRow}>
            <Pressable
              onPress={() => setSelectedId(ALL_PLAYERS_ID)}
              accessibilityRole="button"
              accessibilityState={{ selected: allSelected }}
              accessibilityLabel="Control all players"
              style={[styles.chip, allSelected && styles.chipSelected]}
            >
              <Text style={[styles.chipText, allSelected && styles.chipTextSelected]}>All</Text>
            </Pressable>
            {players.map((player) => {
              const selected = !allSelected && player.id === main?.id;
              return (
                <Pressable
                  key={player.id}
                  onPress={() => setSelectedId(player.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Control ${player.app}`}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <Text
                    style={[styles.chipText, selected && styles.chipTextSelected]}
                    numberOfLines={1}
                  >
                    {player.app}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
      {mediaOn ? null : <Text style={styles.notice}>{GROUP_OFF_COPY.media}</Text>}
    </NeuView>
  );

  const volume = (
    <NeuView radius={radius.xl} style={[styles.volumeCard, !volumeOn && styles.dim]}>
      <NeuView radius={MUTE_SIZE / 2}>
        <Pressable
          style={styles.muteButton}
          onPress={press('volume.mute')}
          disabled={!volumeOn}
          accessibilityRole="button"
          accessibilityLabel={muted ? 'Unmute' : 'Mute'}
        >
          <Ionicons
            name={muted ? 'volume-mute' : 'volume-high'}
            size={20}
            color={colors.textPrimary}
          />
        </Pressable>
      </NeuView>
      <View style={styles.sliderWrap}>
        <VolumeSlider
          value={level ?? 0}
          disabled={!volumeOn}
          onChange={setVolumeLevel}
          onCommit={setVolumeLevel}
        />
      </View>
      <Text style={styles.volumeValue}>{level === null ? '—' : `${level}%`}</Text>
    </NeuView>
  );

  const powerButton = (icon: 'lock-closed' | 'moon', label: string, action: PowerAction) => (
    <NeuView radius={radius.lg} containerStyle={styles.powerWrap} style={styles.powerSurface}>
      <Pressable
        style={styles.powerButton}
        onPress={() => setPendingPower(action)}
        disabled={!powerOn}
        accessibilityRole="button"
        accessibilityLabel={label}
      >
        <Ionicons name={icon} size={20} color={colors.textPrimary} />
        <Text style={styles.powerLabel}>{label}</Text>
      </Pressable>
    </NeuView>
  );

  const power = (
    <View style={styles.powerBlock}>
      <View style={[styles.powerRow, !powerOn && styles.dim]}>
        {powerButton('lock-closed', 'Lock PC', 'system.lock')}
        {powerButton('moon', 'Sleep PC', 'system.sleep')}
      </View>
      <Text style={styles.notice}>
        {powerOn ? 'Lock and sleep ask you to confirm first.' : GROUP_OFF_COPY.power}
      </Text>
    </View>
  );

  const switcher = <SectionSwitch value={section} onChange={setSection} />;

  if (section === 'obs') {
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.inner, columnStyle]}>
          <ObsPanel switcher={switcher} landscape={landscape} />
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={[styles.inner, columnStyle]}>
        {controls.error ? (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <Text style={styles.errorText}>{controls.error}</Text>
          </View>
        ) : null}
        {landscape ? (
          <View style={styles.columns}>
            <View style={styles.column}>
              {switcher}
              {media}
              {volume}
            </View>
            <View style={styles.column}>{power}</View>
          </View>
        ) : (
          <>
            {switcher}
            {media}
            {volume}
            {power}
          </>
        )}
        <PowerConfirmSheet
          action={pendingPower}
          pcName={activePc?.pcName ?? ''}
          onCancel={() => setPendingPower(null)}
          onConfirm={confirmPower}
        />
      </View>
    </ScrollView>
  );
};

const TRANSPORT_SIZE = 52;
const PLAY_SIZE = 68;
const MUTE_SIZE = 40;
const ART_SIZE = 80;

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    content: { padding: spacing.lg, paddingBottom: 120 },
    // Fills the width on phones; on tablets the cap above centres it.
    inner: { width: '100%', alignSelf: 'center', gap: spacing.lg },
    columns: { flexDirection: 'row', gap: spacing.lg },
    column: { flex: 1, gap: spacing.lg },
    card: { padding: spacing.lg, gap: spacing.lg },
    dim: { opacity: 0.5 },
    section: { ...typography.caption, color: colors.textSecondary, letterSpacing: 1 },
    nowPlaying: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    art: {
      width: ART_SIZE,
      height: ART_SIZE,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden'
    },
    artImage: { width: ART_SIZE, height: ART_SIZE },
    playerText: { flex: 1, gap: 2 },
    stateLabel: { ...typography.caption, color: colors.accentStrong, letterSpacing: 1 },
    title: { ...typography.label, fontSize: 18, color: colors.textPrimary },
    artist: { ...typography.caption, color: colors.textSecondary },
    lyricsRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    lyricsText: { flex: 1, gap: 2 },
    lyricsLabel: { ...typography.label, color: colors.textPrimary },
    lyricsNote: { ...typography.caption, color: colors.textSecondary },
    mediaRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 20 },
    roundButton: {
      width: TRANSPORT_SIZE,
      height: TRANSPORT_SIZE,
      borderRadius: TRANSPORT_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center'
    },
    playButton: {
      width: PLAY_SIZE,
      height: PLAY_SIZE,
      borderRadius: PLAY_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.accent
    },
    controlling: { gap: spacing.sm },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    chip: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.panel
    },
    chipSelected: { backgroundColor: colors.accent, borderColor: colors.accent },
    chipText: { ...typography.caption, color: colors.textPrimary },
    chipTextSelected: { color: colors.onAccent },
    volumeCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md
    },
    sliderWrap: { flex: 1 },
    volumeValue: {
      ...typography.label,
      color: colors.textPrimary,
      minWidth: 44,
      textAlign: 'right'
    },
    muteButton: {
      width: MUTE_SIZE,
      height: MUTE_SIZE,
      borderRadius: MUTE_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center'
    },
    powerBlock: { gap: spacing.sm },
    powerRow: { flexDirection: 'row', gap: spacing.lg },
    powerWrap: { flex: 1 },
    powerSurface: { alignSelf: 'stretch' },
    powerButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.lg
    },
    powerLabel: { ...typography.label, color: colors.textPrimary },
    notice: { ...typography.caption, color: colors.textSecondary },
    errorBanner: {
      padding: spacing.sm,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: colors.bgElevated
    },
    errorText: { ...typography.caption, color: colors.danger }
  });
