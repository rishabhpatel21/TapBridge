import type { MediaPlayer, MediaPlayState } from '../types/ws';

const STATES: MediaPlayState[] = ['playing', 'paused', 'stopped', 'unknown'];
const MAX_TEXT_LENGTH = 120;
const MAX_PLAYERS = 12;

const text = (value: unknown): string =>
  typeof value === 'string' ? value.slice(0, MAX_TEXT_LENGTH) : '';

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
      state: STATES.includes(row.state as MediaPlayState)
        ? (row.state as MediaPlayState)
        : 'unknown'
    });
    if (players.length >= MAX_PLAYERS) break;
  }
  return players;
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

/** One line under the app name: "Title - Artist", whichever parts exist. */
export const describeTrack = (player: Pick<MediaPlayer, 'title' | 'artist'>): string =>
  [player.title, player.artist].filter((part) => part.length > 0).join(' · ');
