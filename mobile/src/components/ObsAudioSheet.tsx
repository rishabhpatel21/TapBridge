import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NeuView } from './NeuView';
import { ObsSheet } from './ObsSheet';
import { VolumeSlider } from './VolumeSlider';
import type { ObsInput, ObsState } from '../services/obsState';
import {
  FADER_STEPS,
  MIXER_HOLD_MS,
  type MixerHold,
  isSameLevel,
  OBS_MIXER_EMPTY_TEXT,
  OBS_MIXER_SUBTITLE,
  dbToSliderValue,
  formatDb,
  shownDb,
  sliderValueToDb,
  stepDb
} from '../services/obsMixer';
import { useTheme } from '../theme/ThemeContext';
import { neuInsetStyle } from '../theme/shadow';
import { radius, spacing } from '../theme/spacing';
import { fontFamily, typography } from '../theme/typography';

const CARD_HEIGHT = 66;
const CARD_PADDING = 11;
const MUTE_SIZE = 44;
const NO_LEVEL_TEXT = 'No level';
/** Raised cards cast a shadow about this far; the list leaves that much room so it is not cut. */
const SHADOW_BLEED = 22;

type Props = {
  visible: boolean;
  /** The live OBS state, or null once the connection or OBS is gone. */
  state: ObsState | null;
  /** A mute is waiting for the PC. */
  muteBusy: boolean;
  /** An error from the PC to show inside the sheet, which covers the panel's own notice. */
  error: string | null;
  onClose: () => void;
  onMute: (input: string) => void;
  /** Sends a level. Returns false when it could not be sent. */
  onVolume: (input: string, db: number) => boolean;
};

type RowProps = {
  input: ObsInput;
  muteBusy: boolean;
  /** Two cards side by side, as in landscape. */
  half: boolean;
  onMute: (input: string) => void;
  onVolume: (input: string, db: number) => boolean;
};

const MixerRow = ({ input, muteBusy, half, onMute, onVolume }: RowProps) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [hold, setHold] = useState<MixerHold | null>(null);

  // An answer about the sent level ends the hold, or else time does.
  useEffect(() => {
    if (!hold) return undefined;
    if (isSameLevel(hold.db, input.volumeDb)) {
      setHold(null);
      return undefined;
    }
    const timer = setTimeout(
      () => setHold(null),
      Math.max(0, MIXER_HOLD_MS - (Date.now() - hold.releasedAt))
    );
    return () => clearTimeout(timer);
  }, [hold, input.volumeDb]);

  const unreadable = input.volumeDb === null || input.volumeDb === undefined;
  const shown = shownDb({ pcDb: input.volumeDb, hold, now: Date.now() });
  const level = formatDb(shown);

  const send = (db: number) => {
    // Only a level that really went out is held; otherwise the PC's own level shows at once.
    const sent = onVolume(input.name, db);
    setHold(sent ? { db, releasedAt: Date.now() } : null);
  };

  return (
    <NeuView
      radius={radius.lg}
      containerStyle={[styles.cardWrap, half && styles.cardHalf]}
      style={styles.card}
    >
      <Pressable
        onPress={() => onMute(input.name)}
        disabled={muteBusy}
        style={[styles.mutePress, muteBusy && styles.busy]}
        accessibilityRole="button"
        accessibilityLabel={`${input.muted ? 'Unmute' : 'Mute'} ${input.name}`}
        accessibilityState={{ selected: input.muted, busy: muteBusy, disabled: muteBusy }}
      >
        {input.muted ? (
          <View style={[styles.muteFace, styles.muteInset]}>
            <Ionicons name="volume-mute" size={22} color={colors.danger} />
          </View>
        ) : (
          <NeuView radius={MUTE_SIZE / 2} style={styles.muteFace}>
            <Ionicons name="volume-high" size={22} color={colors.textPrimary} />
          </NeuView>
        )}
      </Pressable>
      <View style={styles.body}>
        <View style={styles.line}>
          <Text
            style={[styles.name, input.muted && styles.secondary]}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {input.name}
          </Text>
          <Text
            style={[styles.level, input.muted ? styles.mutedText : styles.secondary]}
            numberOfLines={1}
          >
            {input.muted ? 'Muted' : unreadable ? NO_LEVEL_TEXT : level}
          </Text>
        </View>
        <VolumeSlider
          variant="mixer"
          tone={input.muted ? 'muted' : 'accent'}
          max={FADER_STEPS}
          value={dbToSliderValue(shown)}
          disabled={unreadable}
          label={`${input.name} volume`}
          valueText={input.muted ? `${level}, muted` : level}
          onChange={(value) => {
            onVolume(input.name, sliderValueToDb(value));
          }}
          onCommit={(value) => send(sliderValueToDb(value))}
          onStep={(direction) => send(stepDb(shown, direction))}
        />
      </View>
    </NeuView>
  );
};

/** The audio mixer: one raised card per OBS input with a mute button and a level slider. */
export const ObsAudioSheet = ({
  visible,
  state,
  muteBusy,
  error,
  onClose,
  onMute,
  onVolume
}: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // The sheet keeps the last inputs while it slides away after the connection is gone.
  const last = useRef<ObsState | null>(state);
  useEffect(() => {
    if (state) last.current = state;
  }, [state]);
  const shown = state ?? last.current;
  const inputs = shown?.inputs ?? [];

  return (
    <ObsSheet
      visible={visible}
      title="Audio"
      subtitle={OBS_MIXER_SUBTITLE}
      closeLabel="Close audio"
      onClose={onClose}
    >
      {({ landscape, contentMaxHeight }) => (
        <>
          {error ? (
            <Text style={styles.error} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          {inputs.length === 0 ? (
            <Text style={styles.empty}>{OBS_MIXER_EMPTY_TEXT}</Text>
          ) : (
            <ScrollView
              style={{ maxHeight: contentMaxHeight, flexGrow: 0 }}
              contentContainerStyle={[styles.list, landscape && styles.listColumns]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {inputs.map((input) => (
                <MixerRow
                  key={input.name}
                  input={input}
                  muteBusy={muteBusy}
                  half={landscape}
                  onMute={onMute}
                  onVolume={onVolume}
                />
              ))}
            </ScrollView>
          )}
        </>
      )}
    </ObsSheet>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    list: {
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: SHADOW_BLEED
    },
    listColumns: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
    cardWrap: { alignSelf: 'stretch' },
    cardHalf: { width: '48.5%', alignSelf: 'auto' },
    card: {
      minHeight: CARD_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: CARD_PADDING
    },
    mutePress: { width: MUTE_SIZE, height: MUTE_SIZE },
    muteFace: {
      width: MUTE_SIZE,
      height: MUTE_SIZE,
      borderRadius: MUTE_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center'
    },
    muteInset: { ...neuInsetStyle(colors) },
    busy: { opacity: 0.6 },
    body: { flex: 1, minWidth: 0 },
    line: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm
    },
    name: { flex: 1, fontFamily: fontFamily.semibold, fontSize: 14, color: colors.textPrimary },
    level: {
      fontFamily: fontFamily.medium,
      fontSize: 12,
      textAlign: 'right',
      fontVariant: ['tabular-nums']
    },
    secondary: { color: colors.textSecondary },
    mutedText: { color: colors.danger },
    empty: {
      ...typography.body,
      color: colors.textSecondary,
      textAlign: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.xl
    },
    error: {
      ...typography.body,
      color: colors.danger,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm
    }
  });
