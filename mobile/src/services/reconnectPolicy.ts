export const RECONNECT_BASE_DELAY_MS = 1_000;
export const RECONNECT_MAX_DELAY_MS = 8_000;
/** Automatic retries after a failed or lost connection, before the user has to ask again. */
export const MAX_RECONNECT_ATTEMPTS = 3;

/** Exponential backoff for the given zero-based attempt, capped at the maximum. */
export const reconnectDelayMs = (attempt: number): number => {
  const safeAttempt = Number.isFinite(attempt) && attempt > 0 ? Math.floor(attempt) : 0;
  return Math.min(RECONNECT_BASE_DELAY_MS * Math.pow(2, safeAttempt), RECONNECT_MAX_DELAY_MS);
};

/** Delay before the given zero-based retry, or null once the automatic retries are used up. */
export const nextReconnectDelayMs = (attempt: number): number | null =>
  attempt >= MAX_RECONNECT_ATTEMPTS ? null : reconnectDelayMs(attempt);

export interface ForegroundResumeState {
  appState: string;
  previousAppState: string;
  wantsConnection: boolean;
  authenticated: boolean;
}

/**
 * True when the app just came back to the foreground and a wanted connection
 * is not currently authenticated, so a pending backoff should be skipped.
 */
export const shouldResumeOnForeground = (state: ForegroundResumeState): boolean => {
  const cameToForeground = state.appState === 'active' && state.previousAppState !== 'active';
  return cameToForeground && state.wantsConnection && !state.authenticated;
};
