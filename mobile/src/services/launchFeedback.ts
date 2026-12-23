import type { LaunchOutcome } from '../types/pairing';

export type LaunchFeedback = 'accepted' | 'failed';

/** Longest request id the PC accepts. */
export const MAX_REQUEST_ID_LENGTH = 64;
/** Launches that may wait for an answer at once; the oldest is forgotten past this. */
export const MAX_WAITING_LAUNCHES = 32;

/**
 * What a tile shows for the PC's answer to a launch. 'unknown' and an answer with nothing
 * waiting show nothing.
 */
export const launchFeedbackFor = (
  pendingId: string | null,
  outcome: LaunchOutcome
): { id: string; result: LaunchFeedback } | null => {
  if (!pendingId) return null;
  if (outcome === 'accepted' || outcome === 'failed') return { id: pendingId, result: outcome };
  return null;
};

export type LaunchTracker = {
  /** Remembers that this tile waits for an answer; returns the request id to send. */
  begin: (tileId: string) => string;
  /**
   * The tile an answer belongs to. An answer with a request id belongs to the tile that sent it
   * (null when that launch is unknown). An answer without one comes from an older PC app and
   * belongs to the tile tapped last that is still waiting. The launch is no longer waiting after.
   */
  take: (requestId: string | undefined) => string | null;
  /** Forgets every waiting launch, e.g. when the connection is lost. */
  clear: () => void;
};

/** Plain characters only, well inside the PC's length limit. */
export const makeRequestId = (counter: number, now: number): string =>
  `l${now.toString(36)}-${counter.toString(36)}`.slice(0, MAX_REQUEST_ID_LENGTH);

export const createLaunchTracker = (now: () => number = Date.now): LaunchTracker => {
  const waiting = new Map<string, string>();
  let counter = 0;
  return {
    begin: (tileId) => {
      counter += 1;
      const requestId = makeRequestId(counter, now());
      waiting.set(requestId, tileId);
      while (waiting.size > MAX_WAITING_LAUNCHES) {
        const oldest = waiting.keys().next().value;
        if (oldest === undefined) break;
        waiting.delete(oldest);
      }
      return requestId;
    },
    take: (requestId) => {
      if (requestId !== undefined) {
        const tileId = waiting.get(requestId) ?? null;
        waiting.delete(requestId);
        return tileId;
      }
      const newest = Array.from(waiting.keys()).pop();
      if (newest === undefined) return null;
      const tileId = waiting.get(newest) ?? null;
      waiting.delete(newest);
      return tileId;
    },
    clear: () => waiting.clear()
  };
};
