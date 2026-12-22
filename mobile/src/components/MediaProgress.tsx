import React, { useEffect, useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { spacing } from '../theme/spacing';
import { typography } from '../theme/typography';
import {
  formatClock,
  interpolatePosition,
  progressRatio,
  seekTargetSeconds
} from '../services/mediaPlayers';
import type { MediaPlayer } from '../types/ws';

const TRACK_HEIGHT = 6;
const TOUCH_HEIGHT = 32;
const TICK_MS = 1000;

type Props = { player: MediaPlayer; onSeek?: (positionSec: number) => void };

/**
 * Progress bar with the elapsed and total time; tapping it jumps to that point. The PC reports the position every few
 * seconds, so while the track plays the bar moves on a local one-second timer in between.
 */
export const MediaProgress = ({ player, onSeek }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [now, setNow] = useState(() => Date.now());
  // Time of the last report from the PC, so the bar restarts from the new position each time.
  const reportedAt = useMemo(() => Date.now(), [player.id, player.positionSec, player.state]); // eslint-disable-line react-hooks/exhaustive-deps
  const playing = player.state === 'playing';
  const [barWidth, setBarWidth] = useState(0);
  // Where the person tapped, shown until the PC reports a new position.
  const [tapped, setTapped] = useState<{ sec: number; at: number } | null>(null);
  useEffect(() => setTapped(null), [player.id, player.positionSec]);

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [playing]);

  const position = tapped
    ? interpolatePosition(tapped.sec, player.durationSec, playing, now - tapped.at)
    : interpolatePosition(player.positionSec, player.durationSec, playing, now - reportedAt);
  const ratio = progressRatio(position, player.durationSec);
  if (position === null || player.durationSec === null || ratio === null) return null;

  const seekTo = (x: number) => {
    const target = seekTargetSeconds(x, barWidth, player.durationSec);
    if (target === null || !onSeek) return;
    setTapped({ sec: target, at: Date.now() });
    onSeek(target);
  };

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Track progress"
      accessibilityValue={{ min: 0, max: player.durationSec, now: Math.round(position) }}
    >
      <Pressable
        style={styles.touch}
        disabled={!onSeek}
        onLayout={(event: LayoutChangeEvent) => setBarWidth(event.nativeEvent.layout.width)}
        onPress={(event) => seekTo(event.nativeEvent.locationX)}
        accessibilityLabel="Seek in track"
      >
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.round(ratio * 100)}%` }]} />
        </View>
      </Pressable>
      <View style={styles.times}>
        <Text style={styles.time}>{formatClock(position)}</Text>
        <Text style={styles.time}>{formatClock(player.durationSec)}</Text>
      </View>
    </View>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    touch: { height: TOUCH_HEIGHT, justifyContent: 'center' },
    track: {
      height: TRACK_HEIGHT,
      borderRadius: TRACK_HEIGHT / 2,
      backgroundColor: colors.bg,
      borderWidth: 1,
      borderTopColor: colors.neuShade,
      borderLeftColor: colors.neuShade,
      borderBottomColor: colors.neuHighlight,
      borderRightColor: colors.neuHighlight,
      overflow: 'hidden'
    },
    fill: { height: '100%', backgroundColor: colors.accentStrong },
    times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs },
    time: { ...typography.caption, color: colors.textSecondary }
  });
