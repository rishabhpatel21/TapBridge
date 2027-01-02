import type { ServerMessage } from '../types/ws';
import { SystemAction, parseEnabledActions } from './systemActions';
import type { MediaPlayer } from '../types/ws';
import { ArtworkCache, parsePlayers, resolveArtwork } from './mediaPlayers';
import type { RunningApp, RunningResult, Screen, ScreensIdentifyResult } from '../types/ws';
import {
  RunningManage,
  parseManage,
  parseRunningApps,
  parseRunningResult,
  sameManage
} from './runningApps';
import { parseIdentifyResult, parseScreens } from './screens';
import { PlaceResultInfo, parsePlaceResult } from './placements';
import { LaunchAnswerEntry, addLaunchAnswer } from './sceneAnswers';
import { ObsAction, ObsState, isObsErrorCode, parseObsState } from './obsState';

export type VolumeReading = { level: number | null; muted: boolean | null };

export type ControlsState = {
  /** Actions the PC allows, or null until the PC has answered. */
  enabled: SystemAction[] | null;
  volume: VolumeReading | null;
  /** Players the PC reports, or null until it has answered (or when it cannot report). */
  players: MediaPlayer[] | null;
  /** True once the PC said it can push music changes. An older PC never does. */
  mediaPush: boolean;
  /** Covers already received, so a push without the image can reuse it. */
  mediaArtwork: ArtworkCache;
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
  /** What the PC can do with open apps, or null when it did not say (an older PC app). */
  runningManage: RunningManage;
  /** Apps with windows open on the PC, or null until it has answered. */
  runningApps: RunningApp[] | null;
  /** The PC's screens, or null until it has listed them (or when it cannot). */
  runningScreens: Screen[] | null;
  /** The PC's answer to the last Identify. A new object each time. */
  screensIdentifyResult: ScreensIdentifyResult | null;
  /** The PC's answer to the last bring to front, close or force close. A new object each time. */
  runningResult: RunningResult | null;
  /** The last time the PC could not read its open apps. Cleared by the next list. */
  runningError: string | null;
  /** The PC's answers to launches with a screen, oldest first, the last 24. */
  placeResults: PlaceResultEntry[];
  /** The PC's answers to launches that carried a request id, oldest first. */
  launchAnswers: LaunchAnswerEntry[];
};

export const MAX_PLACE_RESULTS = 24;

/** `seq` grows with every answer, so a reader can tell which ones it has already handled. */
export type PlaceResultEntry = { seq: number; info: PlaceResultInfo };

export const INITIAL_CONTROLS_STATE: ControlsState = {
  enabled: null,
  volume: null,
  players: null,
  mediaPush: false,
  mediaArtwork: {},
  error: null,
  obs: null,
  obsError: null,
  obsErrorInfo: null,
  obsLastAction: null,
  runningManage: null,
  runningApps: null,
  runningScreens: null,
  screensIdentifyResult: null,
  runningResult: null,
  runningError: null,
  placeResults: [],
  launchAnswers: []
};

/** What a PC said about open apps belongs to that connection: forget it when it ends. */
export const dropRunningState = (state: ControlsState): ControlsState =>
  state.runningManage === null &&
  state.runningApps === null &&
  state.runningScreens === null &&
  state.screensIdentifyResult === null &&
  state.runningResult === null &&
  state.runningError === null
    ? state
    : {
        ...state,
        runningManage: null,
        runningApps: null,
        runningScreens: null,
        screensIdentifyResult: null,
        runningResult: null,
        runningError: null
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
  if (msg.type === 'running') {
    const manage = parseManage(msg.payload.manage);
    return sameManage(manage, state.runningManage) ? state : { ...state, runningManage: manage };
  }
  if (msg.type === 'running.apps') {
    // The list answer names only `close`. What the PC said about screens before must stay.
    const screens = Array.isArray(msg.payload.screens) ? parseScreens(msg.payload.screens) : null;
    const knowsScreens = screens !== null || state.runningManage?.screens === true;
    const move =
      typeof msg.payload.move === 'boolean' ? msg.payload.move : state.runningManage?.move;
    return {
      ...state,
      runningApps: parseRunningApps(msg.payload.apps),
      runningScreens: screens ?? state.runningScreens,
      runningManage: {
        close: msg.payload.close === true,
        ...(knowsScreens ? { screens: true as const } : {}),
        ...(typeof move === 'boolean' ? { move } : {})
      },
      runningError: null
    };
  }
  if (msg.type === 'screens.identify.result') {
    const result = parseIdentifyResult(msg.payload);
    return result ? { ...state, screensIdentifyResult: result } : state;
  }
  if (msg.type === 'status') {
    const { requestId, launchStatus } = msg.payload;
    if (!requestId || (launchStatus !== 'accepted' && launchStatus !== 'failed')) return state;
    return {
      ...state,
      launchAnswers: addLaunchAnswer(state.launchAnswers, requestId, launchStatus)
    };
  }
  // Only an error for one of our launches carries a request id; other errors are handled below.
  if (msg.type === 'error' && msg.payload.requestId) {
    return {
      ...state,
      launchAnswers: addLaunchAnswer(state.launchAnswers, msg.payload.requestId, 'failed')
    };
  }
  if (msg.type === 'place.result') {
    const result = parsePlaceResult(msg.payload);
    if (!result) return state;
    const seq = (state.placeResults[state.placeResults.length - 1]?.seq ?? 0) + 1;
    return {
      ...state,
      placeResults: [...state.placeResults, { seq, info: result }].slice(-MAX_PLACE_RESULTS)
    };
  }
  if (msg.type === 'running.result') {
    const result = parseRunningResult(msg.payload);
    return result ? { ...state, runningResult: result } : state;
  }
  if (msg.type === 'error' && msg.payload.code === 'running_failed') {
    return { ...state, runningError: msg.payload.message };
  }
  if (msg.type === 'system_actions') {
    return { ...state, enabled: parseEnabledActions(msg.payload.actions), error: null };
  }
  if (msg.type === 'volume.level') {
    return { ...state, volume: parseReading(msg.payload), error: null };
  }
  if (msg.type === 'media.players') {
    const resolved = resolveArtwork(parsePlayers(msg.payload.players), state.mediaArtwork);
    return {
      ...state,
      players: resolved.players,
      mediaArtwork: resolved.cache,
      mediaPush: state.mediaPush || msg.payload.push === true,
      error: null
    };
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
