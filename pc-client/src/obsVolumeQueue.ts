/**
 * Paces the volume changes of one phone. A slider can produce far more changes than OBS needs,
 * and every one of them costs OBS a few requests. At most `maxPerSecond` go out in any one second,
 * one at a time. Changes that have to wait are merged: only the newest value per input is kept, so
 * the final position of a drag is never lost and nothing piles up behind a slow OBS.
 */
export const OBS_VOLUME_MAX_PER_SECOND = 20;
const WINDOW_MS = 1_000;
/** A phone can only name inputs OBS has; this keeps a hostile one from growing the queue. */
const MAX_PENDING_INPUTS = 100;

export type VolumeQueueDeps = {
  send: (input: string, db: number) => Promise<void>;
  maxPerSecond?: number;
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
};

export type VolumeQueue = {
  submit(input: string, db: number): void;
  /** Forgets everything that waits and stops the timer. Later submits are ignored. */
  dispose(): void;
};

export const createVolumeQueue = (deps: VolumeQueueDeps): VolumeQueue => {
  const maxPerSecond = deps.maxPerSecond ?? OBS_VOLUME_MAX_PER_SECOND;
  const now = deps.now ?? Date.now;
  const setTimer =
    deps.setTimer ??
    ((callback, ms) => {
      const timer = setTimeout(callback, ms);
      timer.unref();
      return timer;
    });
  const clearTimer = deps.clearTimer ?? ((timer) => clearTimeout(timer as NodeJS.Timeout));

  const pending = new Map<string, number>();
  let sentAt: number[] = [];
  let inFlight = false;
  let timer: unknown = null;
  let disposed = false;

  const pump = (): void => {
    if (disposed || inFlight || pending.size === 0) return;
    const current = now();
    sentAt = sentAt.filter((time) => current - time < WINDOW_MS);
    if (sentAt.length >= maxPerSecond) {
      if (timer === null) {
        timer = setTimer(
          () => {
            timer = null;
            pump();
          },
          Math.max(1, sentAt[0] + WINDOW_MS - current)
        );
      }
      return;
    }
    const [input, db] = pending.entries().next().value as [string, number];
    pending.delete(input);
    sentAt.push(current);
    inFlight = true;
    deps
      .send(input, db)
      .catch(() => undefined)
      .finally(() => {
        inFlight = false;
        pump();
      });
  };

  return {
    submit(input, db) {
      if (disposed) return;
      // Re-inserting keeps the map in the order of the newest change.
      pending.delete(input);
      pending.set(input, db);
      if (pending.size > MAX_PENDING_INPUTS) {
        pending.delete(pending.keys().next().value as string);
      }
      pump();
    },
    dispose() {
      disposed = true;
      pending.clear();
      if (timer !== null) clearTimer(timer);
      timer = null;
    }
  };
};
