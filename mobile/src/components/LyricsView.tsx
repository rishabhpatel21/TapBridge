import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import type { LyricLine } from '../services/lrc';
import { currentLineIndex, lyricsWindow } from '../services/lrc';
import { interpolatePosition } from '../services/mediaPlayers';
import type { MediaPlayer } from '../types/ws';

const TICK_MS = 400;

type Props = { player: MediaPlayer; lines: readonly LyricLine[] };

/** A few lyric lines around the one being sung, moved on by the playback position. */
export const LyricsView = ({ player, lines }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [now, setNow] = useState(() => Date.now());
  // Time of the last report from the PC, so the position restarts from each new report.
  const reportedAt = useMemo(() => Date.now(), [player.id, player.positionSec, player.state]); // eslint-disable-line react-hooks/exhaustive-deps
  const playing = player.state === 'playing';

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [playing]);

  const position = interpolatePosition(
    player.positionSec,
    player.durationSec,
    playing,
    now - reportedAt
  );
  const rows = lyricsWindow(lines, currentLineIndex(lines, position));
  if (rows.length === 0) return null;

  return (
    <View style={styles.box} accessible accessibilityLabel="Lyrics">
      {rows.map((row) => (
        <Text
          key={row.key}
          numberOfLines={2}
          style={[styles.line, row.role === 'current' ? styles.current : styles.other]}
        >
          {row.text}
        </Text>
      ))}
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    box: { gap: spacing.xs, alignItems: 'center', paddingVertical: spacing.sm },
    line: { ...typography.label, textAlign: 'center' },
    current: { color: colors.accentStrong, fontSize: 18 },
    other: { color: colors.textSecondary, opacity: 0.7, fontSize: 14 }
  });
