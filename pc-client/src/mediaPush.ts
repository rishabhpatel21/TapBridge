import crypto from 'crypto';
import type { MediaPlayer, MediaResult } from './mediaSessions';

/**
 * Pushes music changes to phones that asked for them. One shared poll of the PC's players runs
 * only while at least one phone is subscribed; a phone gets a message when something it shows
 * changed (track, state, a seek, a player coming or going), not on a timer. Cover art is the
 * heavy part of a player row, so each connection is sent a cover only when its id differs from
 * the one that connection already holds. Phones that never subscribe keep the plain `media.list`
 * answers with the cover in every row.
 */
export const MEDIA_PUSH_INTERVAL_MS = 1000;
/**
 * A player whose position moves more than this from where normal playback would put it has
 * been seeked (or restarted). Smaller differences are poll jitter; the phone draws the progress
 * itself between messages.
 */
export const MAX_POSITION_DRIFT_SEC = 3;
export const ARTWORK_ID_LENGTH = 16;
const MS_PER_SECOND = 1000;

/** Short, stable id for a cover: the first 16 hex characters of its SHA-256, or '' for none. */
export const artworkIdOf = (artwork: string): string =>
  artwork
    ? crypto.createHash('sha256').update(artwork).digest('hex').slice(0, ARTWORK_ID_LENGTH)
    : '';

const samePosition = (
  previous: MediaPlayer,
  next: MediaPlayer,
  elapsedMs: number
): boolean => {
  if (previous.positionSec === null || next.positionSec === null) {
    return previous.positionSec === next.positionSec;
  }
  const advance = previous.state === 'playing' ? Math.max(0, elapsedMs) / MS_PER_SECOND : 0;
  return Math.abs(next.positionSec - (previous.positionSec + advance)) <= MAX_POSITION_DRIFT_SEC;
};

const samePlayer = (previous: MediaPlayer, next: MediaPlayer, elapsedMs: number): boolean =>
  previous.id === next.id &&
  previous.app === next.app &&
  previous.title === next.title &&
  previous.artist === next.artist &&
  previous.album === next.album &&
  previous.state === next.state &&
  previous.durationSec === next.durationSec &&
  previous.artwork === next.artwork &&
  samePosition(previous, next, elapsedMs);

/**
 * True when the phone would show something different. `elapsedMs` is the time since `previous`
 * was taken, so a playing track that simply moved forward is not a change.
 */
export const playersChanged = (
  previous: readonly MediaPlayer[] | null,
  next: readonly MediaPlayer[],
  elapsedMs: number
): boolean =>
  previous === null ||
  previous.length !== next.length ||
  next.some((player, index) => !samePlayer(previous[index], player, elapsedMs));

/** What one connection already holds: player id -> id of the cover it was sent last. */
export type SentArtwork = Map<string, string>;

/**
 * Adds `artworkId` to every row and blanks `artwork` for a row whose cover this connection
 * already holds. Updates `sent` for the covers it does ship and forgets players that are gone.
 */
export const withArtworkIds = (
  players: readonly MediaPlayer[],
  sent: SentArtwork
): MediaPlayer[] => {
  const present = new Set(players.map((player) => player.id));
  for (const id of [...sent.keys()]) if (!present.has(id)) sent.delete(id);
  return players.map((player) => {
    const artworkId = artworkIdOf(player.artwork);
    if (!artworkId) {
      sent.delete(player.id);
      return { ...player, artwork: '' };
    }
    if (sent.get(player.id) === artworkId) return { ...player, artwork: '', artworkId };
    sent.set(player.id, artworkId);
    return { ...player, artworkId };
  });
};

type Subscriber<S> = { socket: S; sent: SentArtwork; needsFull: boolean };

export type MediaPushDeps<S> = {
  list(): Promise<MediaResult<MediaPlayer[]>>;
  /** False while the owner has the media switch off: nothing is read or sent. */
  isEnabled(): boolean;
  /** Delivers one push to a subscribed connection. May drop it if the connection is gone. */
  send(socket: S, players: MediaPlayer[]): void;
  intervalMs?: number;
  now?: () => number;
};

export type MediaPushHub<S> = {
  /** Starts pushing to this connection; the first push carries every cover. Safe to repeat. */
  subscribe(socket: S): void;
  unsubscribe(socket: S): void;
  isSubscribed(socket: S): boolean;
  /** Prepares a list for a subscribed connection's own reply, so its covers are not repeated. */
  prepareReply(socket: S, players: readonly MediaPlayer[]): MediaPlayer[];
  /** Tells the other subscribers about a list read for some other reason (after a control). */
  offer(players: readonly MediaPlayer[], except?: S): void;
  dispose(): void;
};

export const createMediaPushHub = <S>(deps: MediaPushDeps<S>): MediaPushHub<S> => {
  const intervalMs = deps.intervalMs ?? MEDIA_PUSH_INTERVAL_MS;
  const now = deps.now ?? Date.now;
  const subscribers = new Map<S, Subscriber<S>>();
  let last: readonly MediaPlayer[] | null = null;
  let lastAt = 0;
  let timer: NodeJS.Timeout | null = null;
  let inFlight = false;
  let disposed = false;

  const publish = (players: readonly MediaPlayer[], except?: S) => {
    const changed = playersChanged(last, players, now() - lastAt);
    if (changed) {
      last = players;
      lastAt = now();
    }
    for (const subscriber of subscribers.values()) {
      if (subscriber.socket === except) continue;
      if (!changed && !subscriber.needsFull) continue;
      subscriber.needsFull = false;
      try {
        deps.send(subscriber.socket, withArtworkIds(players, subscriber.sent));
      } catch {
        // A connection that cannot be written to is removed by its own close handler.
      }
    }
  };

  const schedule = () => {
    if (disposed || timer || inFlight || subscribers.size === 0) return;
    timer = setTimeout(() => void poll(), intervalMs);
    timer.unref?.();
  };

  const poll = async () => {
    timer = null;
    if (disposed || subscribers.size === 0) return;
    inFlight = true;
    try {
      if (deps.isEnabled()) {
        const result = await deps.list();
        if (result.ok && !disposed && subscribers.size > 0) publish(result.value);
      }
    } catch {
      // A failed read is skipped; the phone keeps what it has and the next poll tries again.
    } finally {
      inFlight = false;
      schedule();
    }
  };

  const stopIfIdle = () => {
    if (subscribers.size > 0) return;
    if (timer) clearTimeout(timer);
    timer = null;
    last = null;
  };

  return {
    subscribe: (socket) => {
      const existing = subscribers.get(socket);
      if (existing) {
        existing.sent.clear();
        existing.needsFull = true;
      } else {
        subscribers.set(socket, { socket, sent: new Map(), needsFull: true });
      }
      if (inFlight) return;
      if (timer) clearTimeout(timer);
      timer = null;
      void poll();
    },
    unsubscribe: (socket) => {
      subscribers.delete(socket);
      stopIfIdle();
    },
    isSubscribed: (socket) => subscribers.has(socket),
    prepareReply: (socket, players) => {
      const subscriber = subscribers.get(socket);
      if (!subscriber) return [...players];
      subscriber.needsFull = false;
      return withArtworkIds(players, subscriber.sent);
    },
    offer: (players, except) => {
      if (subscribers.size > 0) publish(players, except);
    },
    dispose: () => {
      disposed = true;
      subscribers.clear();
      if (timer) clearTimeout(timer);
      timer = null;
    }
  };
};
