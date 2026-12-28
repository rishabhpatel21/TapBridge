import type { MediaPlayer, MediaPlayState } from '../types/ws';

const STATES: MediaPlayState[] = ['playing', 'paused', 'stopped', 'unknown'];
const MAX_TEXT_LENGTH = 120;
const MAX_PLAYERS = 12;
const MAX_DURATION_SEC = 24 * 60 * 60;
const MAX_ARTWORK_LENGTH = 200_000;
const MAX_ARTWORK_URL_LENGTH = 400;
const DATA_IMAGE_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const ARTWORK_ID_PATTERN = /^[0-9a-f]{16}$/;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const MS_PER_SECOND = 1000;
/** Id of the "All" chip: pause and resume every player at once. */
export const ALL_PLAYERS_ID = 'all';

const text = (value: unknown): string =>
  typeof value === 'string' ? value.slice(0, MAX_TEXT_LENGTH) : '';

const seconds = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= MAX_DURATION_SEC
    ? Math.round(value)
    : null;

/** Only an https URL or a small base64 image is shown as a cover; anything else is dropped. */
export const cleanArtwork = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  if (DATA_IMAGE_PATTERN.test(value) && value.length <= MAX_ARTWORK_LENGTH) return value;
  if (value.length > MAX_ARTWORK_URL_LENGTH || !/^https:\/\/[^\s"'<>]+$/.test(value)) return '';
  return value;
};

/** Keeps only well-formed players from a PC message so a bad one cannot break the screen. */
export const parsePlayers = (value: unknown): MediaPlayer[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const players: MediaPlayer[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.id !== 'string' || row.id.length === 0 || seen.has(row.id)) continue;
    seen.add(row.id);
    players.push({
      id: row.id,
      app: text(row.app) || 'Player',
      title: text(row.title),
      artist: text(row.artist),
      ...(text(row.album) ? { album: text(row.album) } : {}),
      state: STATES.includes(row.state as MediaPlayState)
        ? (row.state as MediaPlayState)
        : 'unknown',
      positionSec: seconds(row.positionSec),
      durationSec: seconds(row.durationSec),
      artwork: cleanArtwork(row.artwork),
      ...(typeof row.artworkId === 'string' && ARTWORK_ID_PATTERN.test(row.artworkId)
        ? { artworkId: row.artworkId }
        : {})
    });
    if (players.length >= MAX_PLAYERS) break;
  }
  return players;
};

/** Covers the phone holds, by player id, so a push that leaves the image out can reuse it. */
export type ArtworkCache = Record<string, { id: string; artwork: string }>;

/**
 * Fills in the cover of players whose PC left it out because it was sent before. A row with an
 * image refreshes the cache; a row with an id the cache does not hold stays without a cover (the
 * next full list repairs it); a row with neither drops the entry. Players that left are forgotten.
 */
export const resolveArtwork = (
  players: readonly MediaPlayer[],
  cache: ArtworkCache
): { players: MediaPlayer[]; cache: ArtworkCache } => {
  const next: ArtworkCache = {};
  const resolved = players.map((player) => {
    const { artworkId, ...rest } = player;
    if (rest.artwork) {
      if (artworkId) next[player.id] = { id: artworkId, artwork: rest.artwork };
      return rest;
    }
    const held = artworkId ? cache[player.id] : undefined;
    if (held && held.id === artworkId) {
      next[player.id] = held;
      return { ...rest, artwork: held.artwork };
    }
    return rest;
  });
  return { players: resolved, cache: next };
};

/** The player the main button controls: the one playing, else the first. */
export const currentPlayer = (players: readonly MediaPlayer[] | null): MediaPlayer | null =>
  players?.find((player) => player.state === 'playing') ?? players?.[0] ?? null;

/**
 * Which icon the play/pause button shows. While something plays it offers pause; otherwise play.
 * With no known player it shows play, so the two glyphs are never drawn together.
 */
export const playPauseIcon = (player: Pick<MediaPlayer, 'state'> | null): 'play' | 'pause' =>
  player?.state === 'playing' ? 'pause' : 'play';

export const nextCommandFor = (player: Pick<MediaPlayer, 'state'>): 'play' | 'pause' =>
  player.state === 'playing' ? 'pause' : 'play';

/**
 * What the list looks like right after a play/pause tap, before the PC answers. The tapped
 * players flip between playing and paused so the button reacts at once; the next reply from
 * the PC replaces this guess with the real state.
 */
export const withTogglePlayPause = (
  players: readonly MediaPlayer[],
  ids: readonly string[]
): MediaPlayer[] =>
  players.map((player) =>
    ids.includes(player.id)
      ? { ...player, state: player.state === 'playing' ? 'paused' : 'playing' }
      : player
  );

/** One line under the app name: "Title - Artist", whichever parts exist. */
export const describeTrack = (player: Pick<MediaPlayer, 'title' | 'artist'>): string =>
  [player.title, player.artist].filter((part) => part.length > 0).join(' · ');

/** Position to draw now: the last reported one plus the time since, while playing, capped at the end. */
export const interpolatePosition = (
  positionSec: number | null,
  durationSec: number | null,
  playing: boolean,
  elapsedMs: number
): number | null => {
  if (positionSec === null) return null;
  const advanced = playing ? positionSec + Math.max(0, elapsedMs) / MS_PER_SECOND : positionSec;
  return durationSec === null ? advanced : Math.min(durationSec, advanced);
};

/**
 * Track position, in whole seconds, for a tap at `x` pixels along a bar `width` pixels wide.
 * Taps outside the bar clamp to the start or end; returns null when the bar or length is unknown.
 */
export const seekTargetSeconds = (
  x: number,
  width: number,
  durationSec: number | null
): number | null => {
  if (durationSec === null || !(durationSec > 0) || !(width > 0) || !Number.isFinite(x))
    return null;
  const ratio = Math.min(1, Math.max(0, x / width));
  return Math.round(ratio * durationSec);
};

/** 134 -> "2:14", 3790 -> "1:03:10". */
export const formatClock = (totalSeconds: number): string => {
  const whole = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(whole / SECONDS_PER_HOUR);
  const minutes = Math.floor((whole % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const secs = String(whole % SECONDS_PER_MINUTE).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
};

/** Fraction from 0 to 1 for the progress bar, or null when the length is unknown. */
export const progressRatio = (
  positionSec: number | null,
  durationSec: number | null
): number | null =>
  positionSec === null || durationSec === null || durationSec <= 0
    ? null
    : Math.min(1, Math.max(0, positionSec / durationSec));

/**
 * What the play/pause button does for the "All" chip: pause everything that is playing, or when
 * nothing is playing resume the current player. Returns the player ids and the command for each.
 */
export const allPlayersCommands = (
  players: readonly MediaPlayer[]
): { id: string; command: 'pause' | 'play' }[] => {
  const playing = players.filter((player) => player.state === 'playing');
  if (playing.length > 0) return playing.map((player) => ({ id: player.id, command: 'pause' }));
  const current = currentPlayer(players);
  return current ? [{ id: current.id, command: 'play' }] : [];
};
