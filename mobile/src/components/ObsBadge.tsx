import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { neuInsetStyle } from '../theme/shadow';
import { spacing } from '../theme/spacing';
import { fontFamily } from '../theme/typography';
import { BADGE_TICK_MS, badgeInfo, badgeLabel, hasBadge } from '../services/obsBadge';
import type { ObsState } from '../services/obsState';
import { useAppActive } from '../hooks/useAppActive';
import { BlinkMark } from './BlinkMark';

const BADGE_WIDTH = 104;
const BADGE_HEIGHT = 44;
const MARK_SIZE = 7;
const MARK_RADIUS = 2;
const TEXT_SIZE = 11;

type Props = {
  /** The PC's OBS state, or null when there is none. */
  state: ObsState | null;
  /** When that state arrived; the shown time moves on from here. */
  receivedAt: number;
  onPress: () => void;
};

/**
 * The one-second clock. It lives here, not in the screen, so only the badge redraws every
 * second. It stops while nothing runs or the app is in the background.
 */
const useBadgeNow = (running: boolean, receivedAt: number): number => {
  const appActive = useAppActive();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!running || !appActive) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), BADGE_TICK_MS);
    return () => clearInterval(timer);
  }, [running, appActive]);
  return Math.max(now, receivedAt);
};

/**
 * The inset pill on the PC pill: LIVE and REC with how long each has run. One running shows one
 * centred row. It is its own button and opens the OBS controls.
 */
export const ObsBadge = ({ state, receivedAt, onPress }: Props) => {
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const running = state !== null && (state.streaming || state.recording);
  const now = useBadgeNow(running, receivedAt);
  const info = badgeInfo(state, { receivedAt, now });
  if (!hasBadge(info)) return null;
  return (
    <Pressable
      onPress={onPress}
      style={styles.badge}
      accessibilityRole="button"
      accessibilityLabel={badgeLabel(info)}
    >
      {info.live !== null ? (
        <View style={styles.row}>
          <BlinkMark style={[styles.dot, { backgroundColor: colors.danger }]} />
          <Text style={[styles.text, { color: colors.danger }]} numberOfLines={1}>
            {info.live}
          </Text>
        </View>
      ) : null}
      {info.rec !== null ? (
        <View style={styles.row}>
          <BlinkMark style={[styles.square, { backgroundColor: colors.danger }]} />
          <Text style={[styles.text, { color: colors.textPrimary }]} numberOfLines={1}>
            {info.rec}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    badge: {
      width: BADGE_WIDTH,
      height: BADGE_HEIGHT,
      flexShrink: 0,
      justifyContent: 'center',
      alignItems: 'center',
      gap: 2,
      paddingHorizontal: spacing.xs,
      borderRadius: BADGE_HEIGHT / 2,
      ...neuInsetStyle(colors)
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    dot: { width: MARK_SIZE, height: MARK_SIZE, borderRadius: MARK_SIZE / 2 },
    square: { width: MARK_SIZE, height: MARK_SIZE, borderRadius: MARK_RADIUS },
    text: {
      fontFamily: fontFamily.bold,
      fontSize: TEXT_SIZE,
      letterSpacing: 0.3,
      fontVariant: ['tabular-nums']
    }
  });
