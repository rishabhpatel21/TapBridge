import type { ServerMessage } from '../types/ws';
import { SystemAction, parseEnabledActions } from './systemActions';
import type { MediaPlayer } from '../types/ws';
import { parsePlayers } from './mediaPlayers';
import { ObsAction, ObsState, isObsErrorCode, parseObsState } from './obsState';

export type VolumeReading = { level: number | null; muted: boolean | null };

export type ControlsState = {
  /** Actions the PC allows, or null until the PC has answered. */
  enabled: SystemAction[] | null;
  volume: VolumeReading | null;
  /** Players the PC reports, or null until it has answered (or when it cannot report). */
  players: MediaPlayer[] | null;
  /** Last control-related error from the PC, shown as a short notice. */
  error: string | null;
  /** OBS on the PC, or null until the PC has answered. */
  obs: ObsState | null;
  /** Last OBS error from the PC. Cleared by the next OBS state. */
  obsError: string | null;
  /** The same error with its code. A new object for every error, so repeats can be told apart. */
  obsErrorInfo: { code: string; message: string } | null;
  /** The last OBS action the PC confirmed, or null until one is. */
  obsLastAction: { action: ObsAction; ok: true } | null;
};

export const INITIAL_CONTROLS_STATE: ControlsState = {
  enabled: null,
  volume: null,
  players: null,
  error: null,
  obs: null,
  obsError: null,
  obsErrorInfo: null,
  obsLastAction: null
};

/** Forgets what the last connection said about OBS. The next connection asks again. */
export const dropObsState = (state: ControlsState): ControlsState =>
  state.obs === null &&
  state.obsError === null &&
  state.obsErrorInfo === null &&
  state.obsLastAction === null
    ? state
    : { ...state, obs: null, obsError: null, obsErrorInfo: null, obsLastAction: null };

export type ControlGroup = 'media' | 'volume' | 'power';

const CONTROL_ERROR_CODES = [
  'action_disabled',
  'action_cooldown',
  'action_failed',
  'unsupported_platform',
  'player_not_found'
];

const clampLevel = (level: number): number => Math.min(100, Math.max(0, Math.round(level)));

const parseReading = (payload: { level: unknown; muted: unknown }): VolumeReading => ({
  level:
    typeof payload.level === 'number' && Number.isFinite(payload.level)
      ? clampLevel(payload.level)
      : null,
  muted: typeof payload.muted === 'boolean' ? payload.muted : null
});

/** Applies one server message to the controls state; other messages leave it unchanged. */
export const reduceControlsMessage = (state: ControlsState, msg: ServerMessage): ControlsState => {
  if (msg.type === 'system_actions') {
    return { ...state, enabled: parseEnabledActions(msg.payload.actions), error: null };
  }
  if (msg.type === 'volume.level') {
    return { ...state, volume: parseReading(msg.payload), error: null };
  }
  if (msg.type === 'media.players') {
    return { ...state, players: parsePlayers(msg.payload.players), error: null };
  }
  if (msg.type === 'obs.state') {
    return { ...state, obs: parseObsState(msg.payload), obsError: null, obsErrorInfo: null };
  }
  if (msg.type === 'obs.result') {
    return {
      ...state,
      obsLastAction: { action: msg.payload.action, ok: true },
      obsError: null,
      obsErrorInfo: null
    };
  }
  if (msg.type === 'error' && isObsErrorCode(msg.payload.code)) {
    return {
      ...state,
      obsError: msg.payload.message,
      obsErrorInfo: { code: msg.payload.code ?? '', message: msg.payload.message }
    };
  }
  if (msg.type === 'error' && msg.payload.code && CONTROL_ERROR_CODES.includes(msg.payload.code)) {
    return { ...state, error: msg.payload.message };
  }
  return state;
};

const GROUP_PREFIX: Record<ControlGroup, string> = {
  media: 'media.',
  volume: 'volume.',
  power: 'system.'
};

/** True when the PC allows at least one action of the group. False until the PC has answered. */
export const isGroupEnabled = (enabled: SystemAction[] | null, group: ControlGroup): boolean =>
  enabled !== null && enabled.some((action) => action.startsWith(GROUP_PREFIX[group]));
