import type { ObsAction, ObsState, ObsUnavailableReason } from './obsState';

/** Logic behind the OBS panel on the phone. No React in here, so it can be tested directly. */
export const OBS_POLL_INTERVAL_MS = 3_000;
/** How long to wait for the PC's first OBS answer before calling its TapBridge too old. */
export const OBS_FIRST_ANSWER_WAIT_MS = 5_000;
/** An older PC closes the connection after 5 invalid messages, so asks stay well under it. */
export const OBS_MAX_RETRIES_PER_CONNECTION = 2;
export const OBS_PENDING_TIMEOUT_MS = 8_000;
export const OBS_NOTICE_MS = 5_000;

const MS_PER_SECOND = 1_000;
const SECONDS_PER_HOUR = 3_600;
const SECONDS_PER_MINUTE = 60;

export type ConfirmCopy = {
  title: string;
  body: string;
  confirmLabel: string;
  /** `danger` for the sheet that cuts viewers off. */
  tone: 'default' | 'danger';
};

/** Starting or ending a stream is visible to other people, so both ways ask first. */
export const needsConfirm = (action: ObsAction, _state: ObsState | null): boolean =>
  action === 'stream.toggle';

export const streamConfirmCopy = (state: ObsState | null): ConfirmCopy => {
  if (state?.streaming) {
    return {
      title: 'End stream?',
      body: 'OBS will stop streaming now. Your viewers will be disconnected.',
      confirmLabel: 'End stream',
      tone: 'danger'
    };
  }
  const scene = state?.currentScene ?? '';
  return {
    title: 'Go live?',
    body: scene
      ? `OBS will start streaming now. Viewers will see your current scene: ${scene}.`
      : 'OBS will start streaming now.',
    confirmLabel: 'Go live',
    tone: 'default'
  };
};

export const describeObsReason = (
  reason: ObsUnavailableReason
): { title: string; body: string } => {
  switch (reason) {
    case 'disabled':
      return {
        title: 'OBS control is off',
        body: 'Turn on Control OBS from phones in TapBridge Settings > OBS Studio on your PC.'
      };
    case 'auth_failed':
      return {
        title: 'OBS refused the password',
        body: 'Update it in TapBridge Settings > OBS Studio on your PC.'
      };
    case 'not_running':
      return {
        title: "OBS isn't running",
        body: 'Open OBS and turn on Tools > WebSocket Server Settings > Enable WebSocket server. Then enter its password in TapBridge on your PC.'
      };
  }
};

export const WRONG_PASSWORD_HINT =
  'Wrong password? Update it in TapBridge Settings > OBS Studio on your PC.';

export const UNSUPPORTED_COPY = {
  title: 'Update TapBridge on your PC',
  body: 'OBS controls need a newer version of the TapBridge app on your PC.'
};

export type UnavailableIcon = 'plug' | 'lock' | 'monitor';

/** Which picture the unavailable card shows: a lock for a refused password, a monitor for an old PC app. */
export const unavailableIcon = (view: ObsView): UnavailableIcon => {
  if (view.kind === 'unsupported') return 'monitor';
  if (view.kind === 'unavailable' && view.reason === 'auth_failed') return 'lock';
  return 'plug';
};

const pad = (value: number): string => String(value).padStart(2, '0');

/** HH:MM:SS. Anything that is not a sane number reads as zero. */
export const formatDuration = (ms: number | null | undefined): string => {
  const valid = typeof ms === 'number' && Number.isFinite(ms) && ms > 0 ? ms : 0;
  const total = Math.floor(valid / MS_PER_SECOND);
  const hours = Math.floor(total / SECONDS_PER_HOUR);
  const minutes = Math.floor((total % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  return `${pad(hours)}:${pad(minutes)}:${pad(total % SECONDS_PER_MINUTE)}`;
};

/**
 * The reported running time, moved on by the time since the PC reported it. Null when the
 * output is off or the PC gave no time. A paused output keeps its reported time, and a clock
 * that went backwards never takes it below that.
 */
export const runningMs = (input: {
  reportedMs: number | null;
  receivedAt: number;
  now: number;
  active: boolean;
  paused?: boolean;
}): number | null => {
  const { reportedMs, receivedAt, now, active, paused } = input;
  if (!active || reportedMs === null || !Number.isFinite(reportedMs) || reportedMs < 0) return null;
  if (paused) return reportedMs;
  return reportedMs + Math.max(0, now - receivedAt);
};

/** The microphone input and whether it is muted, or null when there is none to control. */
export const micOf = (state: ObsState): { name: string; muted: boolean } | null => {
  if (!state.micInput) return null;
  const input = state.inputs.find((entry) => entry.name === state.micInput);
  return input ? { name: input.name, muted: input.muted } : null;
};

/**
 * Polling waits for the PC's first answer: an older PC rejects the message and counts it
 * against the phone, so it must only ever be asked once.
 */
export const shouldPollObs = (input: {
  connected: boolean;
  appActive: boolean;
  answered: boolean;
}): boolean => input.connected && input.appActive && input.answered;

export type ObsView =
  | { kind: 'loading' }
  | { kind: 'unsupported' }
  | { kind: 'unavailable'; reason: ObsUnavailableReason }
  | { kind: 'live'; state: ObsState };

export const deriveObsView = (state: ObsState | null, waitedOut: boolean): ObsView => {
  if (!state) return waitedOut ? { kind: 'unsupported' } : { kind: 'loading' };
  if (!state.available) return { kind: 'unavailable', reason: state.reason ?? 'not_running' };
  return { kind: 'live', state };
};

/** The sheet's button must never do the opposite of what it says. */
export const shouldCloseConfirm = (
  openedWhileStreaming: boolean,
  state: ObsState | null,
  connected: boolean
): boolean => !connected || !state || !state.available || state.streaming !== openedWhileStreaming;

export type ObsPending = Partial<Record<ObsAction, { target?: string; at: number }>>;
export type ObsNotice = { text: string; kind: 'error' | 'info'; until: number };
export type ObsUiState = { pending: ObsPending; notice: ObsNotice | null };

export const INITIAL_OBS_UI: ObsUiState = { pending: {}, notice: null };

export type ObsUiEvent =
  | { type: 'tap'; action: ObsAction; target?: string; now: number }
  | { type: 'result'; action: ObsAction; now: number }
  | { type: 'error'; message: string; now: number }
  | { type: 'disconnect' }
  | { type: 'tick'; now: number };

export const REPLAY_SAVED_TEXT = 'Replay saved';

const isPendingAt = (entry: { at: number } | undefined, now: number): boolean =>
  entry !== undefined && now - entry.at < OBS_PENDING_TIMEOUT_MS;

/** False while the same action is still waiting for the PC. */
export const canTap = (ui: ObsUiState, action: ObsAction, now: number): boolean =>
  !isPendingAt(ui.pending[action], now);

export const isPending = (ui: ObsUiState, action: ObsAction, now: number): boolean =>
  isPendingAt(ui.pending[action], now);

export const obsUiReducer = (ui: ObsUiState, event: ObsUiEvent): ObsUiState => {
  switch (event.type) {
    case 'tap':
      if (!canTap(ui, event.action, event.now)) return ui;
      return {
        ...ui,
        pending: { ...ui.pending, [event.action]: { target: event.target, at: event.now } }
      };
    case 'result': {
      const { [event.action]: _done, ...pending } = ui.pending;
      const notice: ObsNotice | null =
        event.action === 'replay.save'
          ? { text: REPLAY_SAVED_TEXT, kind: 'info', until: event.now + OBS_NOTICE_MS }
          : ui.notice;
      return { pending, notice };
    }
    case 'error':
      return {
        pending: {},
        notice: { text: event.message, kind: 'error', until: event.now + OBS_NOTICE_MS }
      };
    case 'disconnect':
      return INITIAL_OBS_UI;
    case 'tick': {
      const noticeExpired = ui.notice !== null && event.now >= ui.notice.until;
      const entries = Object.entries(ui.pending) as [ObsAction, { at: number }][];
      const live = entries.filter(([, entry]) => isPendingAt(entry, event.now));
      if (!noticeExpired && live.length === entries.length) return ui;
      return {
        pending: Object.fromEntries(live.map(([key]) => [key, ui.pending[key]])) as ObsPending,
        notice: noticeExpired ? null : ui.notice
      };
    }
  }
};

/** After a request OBS never confirmed, the screen can't know what happened: look again. */
export const shouldRefreshAfterError = (code: string | undefined): boolean =>
  code === 'obs_unconfirmed';

/**
 * How many obs.state asks this connection has sent without any answer. It lives outside the
 * panel (which unmounts on every Media/OBS switch) and is per connection: an older PC counts
 * every ask as invalid and drops the phone at 5.
 */
export type ObsAskTracker = {
  unanswered: number;
  retries: number;
  firstUnansweredAt: number | null;
};

export const INITIAL_OBS_ASKS: ObsAskTracker = {
  unanswered: 0,
  retries: 0,
  firstUnansweredAt: null
};

/** 'auto' is an ask on opening, reconnecting or returning to the app; 'retry' is Try again. */
export type ObsAskKind = 'auto' | 'retry';

export const decideObsAsk = (
  tracker: ObsAskTracker,
  kind: ObsAskKind,
  now: number
): { send: boolean; tracker: ObsAskTracker } => {
  const allowed =
    kind === 'auto' ? tracker.unanswered === 0 : tracker.retries < OBS_MAX_RETRIES_PER_CONNECTION;
  if (!allowed) return { send: false, tracker };
  return {
    send: true,
    tracker: {
      unanswered: tracker.unanswered + 1,
      retries: tracker.retries + (kind === 'retry' ? 1 : 0),
      firstUnansweredAt: tracker.firstUnansweredAt ?? now
    }
  };
};

/** Any obs.state answer, or a disconnect, starts the count again. */
export const resetObsAsks = (): ObsAskTracker => INITIAL_OBS_ASKS;

/** An ask has waited the full first-answer time with no reply: the PC is too old for OBS. */
export const hasWaitedOutObsAsk = (tracker: ObsAskTracker, now: number): boolean =>
  tracker.firstUnansweredAt !== null && now - tracker.firstUnansweredAt >= OBS_FIRST_ANSWER_WAIT_MS;
