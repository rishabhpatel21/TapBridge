import type { MediaPlayer } from '../types/ws';
import { LyricLine, parseLrc } from './lrc';

/**
 * Synced lyrics from LRCLIB (https://lrclib.net). The phone asks for the song that is playing,
 * sending only its title, artist, album and length, and nothing that identifies the phone or the
 * PC. Failing, slow or empty answers all mean "no lyrics": nothing is shown and nothing breaks.
 */
export const LRCLIB_ORIGIN = 'https://lrclib.net';
export const LYRICS_TIMEOUT_MS = 4000;
/** Bigger answers are dropped; a real lyrics file is a few kilobytes. */
export const MAX_RESPONSE_CHARS = 500_000;
export const MAX_SEARCH_RESULTS = 20;
/** LRCLIB itself matches a length within 2 s; a search hit may be a little further off. */
export const DURATION_TOLERANCE_SEC = 5;
export const LYRICS_STORAGE_KEY = 'tapbridge_lyrics_v1';
export const MAX_CACHED_TRACKS = 30;
export const NOT_FOUND_TTL_MS = 10 * 60 * 1000;
export const FAILED_TTL_MS = 60 * 1000;

/** The only fields that ever leave the phone. */
export type LyricsTrack = {
  title: string;
  artist: string;
  album: string;
  durationSec: number;
};

export type LyricsResult =
  | { kind: 'found'; lines: LyricLine[] }
  | { kind: 'none' }
  | { kind: 'failed' };

/** Browsers play video titles, not songs: they are never looked up. */
const BROWSER_APP = /^(chrome|chromium|edge|msedge|firefox|brave|opera|vivaldi|arc|safari|zen)\b/i;

/** The playing track, when it is a song that can be looked up; null for anything else. */
export const trackForLyrics = (
  player: Pick<MediaPlayer, 'app' | 'title' | 'artist' | 'durationSec'> & { album?: string }
): LyricsTrack | null => {
  const title = player.title.trim();
  const artist = player.artist.trim();
  if (!title || !artist) return null;
  if (BROWSER_APP.test(player.app.trim())) return null;
  if (player.durationSec === null || !(player.durationSec > 0)) return null;
  return { title, artist, album: (player.album ?? '').trim(), durationSec: player.durationSec };
};

export const trackKey = (track: LyricsTrack): string =>
  [track.title, track.artist, track.album, track.durationSec].join('\u0000');

const enc = encodeURIComponent;

export const buildGetUrl = (track: LyricsTrack): string =>
  `${LRCLIB_ORIGIN}/api/get?track_name=${enc(track.title)}&artist_name=${enc(track.artist)}` +
  `&album_name=${enc(track.album)}&duration=${Math.round(track.durationSec)}`;

export const buildSearchUrl = (track: LyricsTrack): string =>
  `${LRCLIB_ORIGIN}/api/search?track_name=${enc(track.title)}&artist_name=${enc(track.artist)}`;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const normalize = (value: string): string => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const syncedOf = (entry: unknown): string =>
  isObject(entry) && typeof entry.syncedLyrics === 'string' ? entry.syncedLyrics : '';

/**
 * The best search hit that has timed lyrics: the same title, a length close to the track's, and
 * the closest length first. A hit for another song is never used, so the lyrics shown are right
 * or absent.
 */
export const pickSearchResult = (results: unknown, track: LyricsTrack): string => {
  if (!Array.isArray(results)) return '';
  const wanted = normalize(track.title);
  let best = '';
  let bestGap = Number.POSITIVE_INFINITY;
  for (const entry of results.slice(0, MAX_SEARCH_RESULTS)) {
    if (!isObject(entry) || !syncedOf(entry)) continue;
    const name = typeof entry.trackName === 'string' ? entry.trackName : '';
    if (normalize(name) !== wanted) continue;
    const duration = typeof entry.duration === 'number' ? entry.duration : Number.NaN;
    const gap = Math.abs(duration - track.durationSec);
    if (!(gap <= DURATION_TOLERANCE_SEC) || gap >= bestGap) continue;
    best = syncedOf(entry);
    bestGap = gap;
  }
  return best;
};

export type LyricsDeps = { fetchFn?: typeof fetch; timeoutMs?: number };

type Fetched = { status: 'ok'; json: unknown } | { status: 'missing' } | { status: 'failed' };

const getJson = async (url: string, deps: LyricsDeps): Promise<Fetched> => {
  const fetchFn = deps.fetchFn ?? fetch;
  const timeoutMs = deps.timeoutMs ?? LYRICS_TIMEOUT_MS;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The race also ends a request that ignores the abort signal.
  const timedOut = new Promise<Fetched>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ status: 'failed' });
    }, timeoutMs);
  });
  const request = (async (): Promise<Fetched> => {
    try {
      const response = await fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        signal: controller.signal
      });
      if (response.status === 404) return { status: 'missing' };
      if (!response.ok) return { status: 'failed' };
      const text = await response.text();
      if (text.length > MAX_RESPONSE_CHARS) return { status: 'failed' };
      return { status: 'ok', json: JSON.parse(text) as unknown };
    } catch {
      return { status: 'failed' };
    }
  })();
  try {
    return await Promise.race([request, timedOut]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const resultFrom = (synced: string): LyricsResult | null => {
  const lines = parseLrc(synced);
  return lines.length > 0 ? { kind: 'found', lines } : null;
};

/**
 * Looks the track up: an exact match by title, artist, album and length first, a search second.
 * `failed` means the service could not be reached in time (worth trying again later); `none`
 * means it answered and has no timed lyrics for this song.
 */
export const fetchLyrics = async (
  track: LyricsTrack,
  deps: LyricsDeps = {}
): Promise<LyricsResult> => {
  let failed = false;
  if (track.album) {
    const exact = await getJson(buildGetUrl(track), deps);
    if (exact.status === 'ok') {
      const found = resultFrom(syncedOf(exact.json));
      if (found) return found;
    } else if (exact.status === 'failed') failed = true;
  }
  const searched = await getJson(buildSearchUrl(track), deps);
  if (searched.status === 'ok') {
    const found = resultFrom(pickSearchResult(searched.json, track));
    if (found) return found;
    return { kind: 'none' };
  }
  return searched.status === 'failed' || failed ? { kind: 'failed' } : { kind: 'none' };
};

/** Lyrics already looked up, per track, so a song is asked for once. Small and in memory only. */
export type LyricsCache = {
  get(key: string): LyricsResult | undefined;
  set(key: string, result: LyricsResult): void;
  clear(): void;
};

export const createLyricsCache = (now: () => number = Date.now): LyricsCache => {
  const entries = new Map<string, { result: LyricsResult; expiresAt: number }>();
  return {
    get: (key) => {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= now()) {
        entries.delete(key);
        return undefined;
      }
      // Re-insert so the most recently used track is the last to be dropped.
      entries.delete(key);
      entries.set(key, entry);
      return entry.result;
    },
    set: (key, result) => {
      const ttl =
        result.kind === 'found'
          ? Number.POSITIVE_INFINITY
          : result.kind === 'none'
            ? NOT_FOUND_TTL_MS
            : FAILED_TTL_MS;
      entries.delete(key);
      entries.set(key, { result, expiresAt: now() + ttl });
      while (entries.size > MAX_CACHED_TRACKS) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
    clear: () => entries.clear()
  };
};

/** The on/off choice kept on this phone. On unless it was turned off. */
export const parseLyricsEnabled = (raw: string | null | undefined): boolean => {
  if (!raw) return true;
  try {
    const parsed: unknown = JSON.parse(raw);
    return !(isObject(parsed) && parsed.enabled === false);
  } catch {
    return true;
  }
};

export const serializeLyricsEnabled = (enabled: boolean): string => JSON.stringify({ enabled });
