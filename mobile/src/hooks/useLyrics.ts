import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { LyricLine } from '../services/lrc';
import {
  LYRICS_STORAGE_KEY,
  LyricsCache,
  LyricsTrack,
  createLyricsCache,
  fetchLyrics,
  parseLyricsEnabled,
  serializeLyricsEnabled,
  trackKey
} from '../services/lyrics';

/** One cache for the whole app run, so going back to a song does not ask again. */
const sharedCache: LyricsCache = createLyricsCache();

/** The on/off choice, kept on this phone. On until the person turns it off. */
export const useLyricsEnabled = (): [boolean, (enabled: boolean) => void] => {
  const [enabled, setEnabledState] = useState(true);
  /** A choice made before the stored one was read must not be overwritten by it. */
  const touched = useRef(false);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(LYRICS_STORAGE_KEY)
      .then((raw) => {
        if (mounted && !touched.current) setEnabledState(parseLyricsEnabled(raw));
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  const setEnabled = useCallback((next: boolean) => {
    touched.current = true;
    setEnabledState(next);
    AsyncStorage.setItem(LYRICS_STORAGE_KEY, serializeLyricsEnabled(next)).catch(() => undefined);
  }, []);

  return [enabled, setEnabled];
};

/**
 * The timed lyrics of `track`, or null while loading, when there are none, or when `track` is
 * null. A request is made only for a track given here (the song that is playing right now) and
 * only once per song; a request still running for the previous song is ignored.
 */
export const useLyrics = (track: LyricsTrack | null): LyricLine[] | null => {
  const [lines, setLines] = useState<LyricLine[] | null>(null);
  const key = track ? trackKey(track) : null;
  const trackRef = useRef(track);
  trackRef.current = track;

  useEffect(() => {
    const wanted = trackRef.current;
    if (!key || !wanted) {
      setLines(null);
      return undefined;
    }
    const cached = sharedCache.get(key);
    if (cached) {
      setLines(cached.kind === 'found' ? cached.lines : null);
      return undefined;
    }
    setLines(null);
    let current = true;
    fetchLyrics(wanted)
      .then((result) => {
        sharedCache.set(key, result);
        if (current) setLines(result.kind === 'found' ? result.lines : null);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [key]);

  return lines;
};
