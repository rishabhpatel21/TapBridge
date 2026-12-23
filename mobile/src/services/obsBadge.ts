import type { ObsState } from './obsState';
import { runningMs } from './obsPanel';

/**
 * The LIVE / REC badge on the PC pill. No React in here, so it can be tested directly.
 * The badge is only a glance: it asks the PC rarely and moves the time on by itself in between.
 */
export const BADGE_POLL_INTERVAL_MS = 10_000;
export const BADGE_TICK_MS = 1_000;

const MS_PER_SECOND = 1_000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3_600;

const pad = (value: number): string => String(value).padStart(2, '0');

/** H:MM:SS with no leading zero on the hours. Anything that is not a sane number reads as 0:00:00. */
export const formatBadgeTime = (ms: number | null | undefined): string => {
  const valid = typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : 0;
  const total = Math.floor(valid / MS_PER_SECOND);
  const hours = Math.floor(total / SECONDS_PER_HOUR);
  const minutes = Math.floor((total % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  return `${hours}:${pad(minutes)}:${pad(total % SECONDS_PER_MINUTE)}`;
};

export type BadgeInfo = {
  /** "LIVE 1:24:08", or just "LIVE" when the PC gave no time. Null when not streaming. */
  live: string | null;
  /** "REC 0:12:40". Null when not recording. */
  rec: string | null;
  liveMs: number | null;
  recMs: number | null;
};

export const NO_BADGE: BadgeInfo = { live: null, rec: null, liveMs: null, recMs: null };

export const badgeInfo = (
  state: ObsState | null,
  clock: { receivedAt: number; now: number }
): BadgeInfo => {
  if (!state || !state.available) return NO_BADGE;
  const liveMs = runningMs({
    reportedMs: state.streamMs,
    receivedAt: clock.receivedAt,
    now: clock.now,
    active: state.streaming
  });
  const recMs = runningMs({
    reportedMs: state.recordMs,
    receivedAt: clock.receivedAt,
    now: clock.now,
    active: state.recording,
    paused: state.recordPaused
  });
  return {
    live: state.streaming ? (liveMs === null ? 'LIVE' : `LIVE ${formatBadgeTime(liveMs)}`) : null,
    rec: state.recording ? (recMs === null ? 'REC' : `REC ${formatBadgeTime(recMs)}`) : null,
    liveMs,
    recMs
  };
};

export const hasBadge = (info: BadgeInfo): boolean => info.live !== null || info.rec !== null;

const plural = (count: number, unit: string): string => `${count} ${unit}${count === 1 ? '' : 's'}`;

/** A span read out loud: "1 hour 24 minutes", "12 minutes", "less than a minute". */
export const describeSpan = (ms: number | null): string => {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return 'a moment';
  const totalMinutes = Math.floor(ms / MS_PER_SECOND / SECONDS_PER_MINUTE);
  const hours = Math.floor(totalMinutes / SECONDS_PER_MINUTE);
  const minutes = totalMinutes % SECONDS_PER_MINUTE;
  if (hours === 0 && minutes === 0) return 'less than a minute';
  return [hours > 0 ? plural(hours, 'hour') : null, minutes > 0 ? plural(minutes, 'minute') : null]
    .filter(Boolean)
    .join(' ');
};

export const OPEN_OBS_HINT = 'Open OBS controls';

/** What a screen reader says for the badge. */
export const badgeLabel = (info: BadgeInfo): string => {
  const parts: string[] = [];
  if (info.live !== null) {
    parts.push(info.liveMs === null ? 'Live' : `Live for ${describeSpan(info.liveMs)}`);
  }
  if (info.rec !== null) {
    parts.push(info.recMs === null ? 'Recording' : `Recording for ${describeSpan(info.recMs)}`);
  }
  return `${parts.join(', ')}. ${OPEN_OBS_HINT}`;
};

export type BadgeContext = {
  connected: boolean;
  appActive: boolean;
  /** The badge is on screen: Home or Controls on the Media tab, not behind another screen. */
  homeVisible: boolean;
};

/** The one ask per connection. The ask tracker still decides whether it really goes out. */
export const shouldAskBadge = (input: BadgeContext & { askedThisConnection: boolean }): boolean =>
  input.connected && input.appActive && input.homeVisible && !input.askedThisConnection;

/**
 * Refreshing every 10 seconds only makes sense once the PC has answered (an older PC counts every
 * ask it cannot answer), OBS control is on, and nothing else is already polling.
 */
export const shouldPollBadge = (
  input: BadgeContext & { answered: boolean; controlOn: boolean; panelPolling: boolean }
): boolean =>
  input.connected &&
  input.appActive &&
  input.homeVisible &&
  input.answered &&
  input.controlOn &&
  !input.panelPolling;

/**
 * Coming back (from the background, from another screen) the badge asks at once when its last
 * answer is older than one poll interval, so an ended stream does not stay "LIVE" for 10 more
 * seconds. Never before the PC has answered once: until then only the one tracked ask goes out.
 */
export const shouldAskOnResume = (input: {
  polling: boolean;
  answered: boolean;
  lastAnswerAt: number | null;
  now: number;
}): boolean =>
  input.polling &&
  input.answered &&
  input.lastAnswerAt !== null &&
  input.now - input.lastAnswerAt > BADGE_POLL_INTERVAL_MS;

/** OBS control is on unless the PC says it is turned off. */
export const isObsControlOn = (state: ObsState | null): boolean =>
  state !== null && !(state.available === false && state.reason === 'disabled');
