import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useConnectionContext } from '../state/ConnectionContext';
import { useTheme } from '../theme/ThemeContext';
import { radius, spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import { isGroupEnabled } from '../services/controlsState';
import {
  currentPlayer,
  describeTrack,
  nextCommandFor,
  playPauseIcon
} from '../services/mediaPlayers';
import type { ControlGroup } from '../services/controlsState';
import type { SystemAction } from '../services/systemActions';
import { PowerConfirmSheet } from './PowerConfirmSheet';
import { VolumeSlider } from './VolumeSlider';

type PowerAction = 'system.lock' | 'system.sleep';

const LANDSCAPE_MIN_WIDTH = 640;
const MEDIA_POLL_INTERVAL_MS = 3000;

const GROUP_OFF_COPY: Record<ControlGroup, string> = {
  media: 'Media controls are turned off on this PC.',
  volume: 'Volume controls are turned off on this PC.',
  power: 'Turned off on this PC. Turn on Lock and sleep in TapBridge settings on your PC.'
};

export const ControlsPanel = () => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();
  const landscape = width >= LANDSCAPE_MIN_WIDTH;
  const {
    controls,
    requestControls,
    requestMediaPlayers,
    controlMediaPlayer,
    sendSystemAction,
    setVolumeLevel,
    activePc,
    status
  } = useConnectionContext();
  const [pendingPower, setPendingPower] = useState<PowerAction | null>(null);

  useEffect(() => {
    if (status === 'connected') requestControls();
  }, [status, requestControls]);

  const mediaOn = isGroupEnabled(controls.enabled, 'media');

  useEffect(() => {
    if (status !== 'connected' || !mediaOn) return undefined;
    const timer = setInterval(requestMediaPlayers, MEDIA_POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [status, mediaOn, requestMediaPlayers]);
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

  const players = controls.players ?? [];
  const main = currentPlayer(controls.players);
  const mainCommand = (command: 'previous' | 'next' | 'play_pause') => () => {
    if (main) controlMediaPlayer(main.id, command);
    else sendSystemAction(`media.${command}` as SystemAction);
  };

  const media = (
    <View style={[styles.card, !mediaOn && styles.dim]}>
      <Text style={styles.section}>PLAYS ON YOUR PC</Text>
      {main ? (
        <View>
          <Text style={styles.playerApp}>{main.app}</Text>
          {describeTrack(main) ? (
            <Text style={styles.playerTrack} numberOfLines={1}>
              {describeTrack(main)}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View style={styles.mediaRow}>
        <Pressable
          style={styles.roundButton}
          onPress={mainCommand('previous')}
          disabled={!mediaOn}
          accessibilityRole="button"
          accessibilityLabel="Previous track"
        >
          <Ionicons name="play-skip-back" size={22} color={colors.textPrimary} />
        </Pressable>
        <Pressable
          style={[styles.roundButton, styles.playButton]}
          onPress={mainCommand('play_pause')}
          disabled={!mediaOn}
          accessibilityRole="button"
          accessibilityLabel={playPauseIcon(main) === 'pause' ? 'Pause' : 'Play'}
        >
          <Ionicons name={playPauseIcon(main)} size={24} color={colors.onAccent} />
        </Pressable>
        <Pressable
          style={styles.roundButton}
          onPress={mainCommand('next')}
          disabled={!mediaOn}
          accessibilityRole="button"
          accessibilityLabel="Next track"
        >
          <Ionicons name="play-skip-forward" size={22} color={colors.textPrimary} />
        </Pressable>
      </View>
      {mediaOn && players.length > 1
        ? players.map((player) => (
            <View key={player.id} style={styles.playerRow}>
              <View style={styles.playerText}>
                <Text style={styles.playerApp} numberOfLines={1}>
                  {player.app}
                </Text>
                <Text style={styles.playerTrack} numberOfLines={1}>
                  {describeTrack(player) || player.state}
                </Text>
              </View>
              <Pressable
                style={styles.smallButton}
                onPress={() => controlMediaPlayer(player.id, nextCommandFor(player))}
                accessibilityRole="button"
                accessibilityLabel={`${nextCommandFor(player) === 'pause' ? 'Pause' : 'Play'} ${player.app}`}
              >
                <Ionicons name={playPauseIcon(player)} size={18} color={colors.textPrimary} />
              </Pressable>
            </View>
          ))
        : null}
      {mediaOn ? null : <Text style={styles.notice}>{GROUP_OFF_COPY.media}</Text>}
    </View>
  );

  const volume = (
    <View style={[styles.card, !volumeOn && styles.dim]}>
      <Text style={styles.section}>VOLUME</Text>
      <View style={styles.volumeHeader}>
        <Text style={styles.volumeLabel}>Volume</Text>
        <Text style={styles.volumeValue}>{level === null ? '—' : `${level}%`}</Text>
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
      </View>
      <VolumeSlider
        value={level ?? 0}
        disabled={!volumeOn}
        onChange={setVolumeLevel}
        onCommit={setVolumeLevel}
      />
      {volumeOn ? null : <Text style={styles.notice}>{GROUP_OFF_COPY.volume}</Text>}
    </View>
  );

  const power = (
    <View style={styles.card}>
      <Text style={styles.section}>POWER</Text>
      <View style={[styles.powerRow, !powerOn && styles.dim]}>
        <PowerTile
          icon="lock-closed"
          label="Lock PC"
          disabled={!powerOn}
          onPress={() => setPendingPower('system.lock')}
        />
        <PowerTile
          icon="moon"
          label="Sleep PC"
          disabled={!powerOn}
          onPress={() => setPendingPower('system.sleep')}
        />
      </View>
      <Text style={styles.notice}>
        {powerOn ? 'Lock and sleep ask you to confirm first.' : GROUP_OFF_COPY.power}
      </Text>
    </View>
  );

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {controls.error ? (
        <View style={styles.errorBanner} accessibilityRole="alert">
          <Text style={styles.errorText}>{controls.error}</Text>
        </View>
      ) : null}
      {landscape ? (
        <View style={styles.columns}>
          <View style={styles.column}>
            {media}
            {volume}
          </View>
          <View style={styles.column}>{power}</View>
        </View>
      ) : (
        <>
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
    </ScrollView>
  );

  function PowerTile(props: {
    icon: 'lock-closed' | 'moon';
    label: string;
    disabled: boolean;
    onPress: () => void;
  }) {
    return (
      <Pressable
        style={styles.powerTile}
        onPress={props.onPress}
        disabled={props.disabled}
        accessibilityRole="button"
        accessibilityLabel={props.label}
      >
        <Ionicons name={props.icon} size={22} color={colors.textPrimary} />
        <Text style={styles.powerLabel}>{props.label}</Text>
      </Pressable>
    );
  }
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    content: { padding: spacing.md, gap: spacing.md, paddingBottom: 120 },
    columns: { flexDirection: 'row', gap: spacing.md },
    column: { flex: 1, gap: spacing.md },
    card: {
      padding: spacing.md,
      gap: spacing.md,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.glass
    },
    dim: { opacity: 0.5 },
    section: { ...typography.caption, color: colors.textSecondary, letterSpacing: 1 },
    mediaRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 20 },
    roundButton: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.bgElevated
    },
    playButton: {
      width: 80,
      borderRadius: 28,
      backgroundColor: colors.accent,
      borderColor: colors.accent
    },
    playerApp: { ...typography.label, color: colors.textPrimary },
    playerTrack: { ...typography.caption, color: colors.textSecondary },
    playerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    playerText: { flex: 1 },
    smallButton: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.bgElevated,
      borderWidth: 1,
      borderColor: colors.outline
    },
    volumeHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    volumeLabel: { ...typography.label, color: colors.textPrimary, flex: 1 },
    volumeValue: { ...typography.label, color: colors.textSecondary },
    muteButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.bgElevated,
      borderWidth: 1,
      borderColor: colors.outline
    },
    powerRow: { flexDirection: 'row', gap: spacing.md },
    powerTile: {
      flex: 1,
      alignItems: 'center',
      gap: spacing.xs,
      paddingVertical: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.outline,
      backgroundColor: colors.bgElevated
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
