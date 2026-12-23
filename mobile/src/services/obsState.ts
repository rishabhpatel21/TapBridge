/** What the phone knows about OBS on the PC. Mirrors pc-client/src/obsActions.ts. */
export type ObsAction =
  | 'stream.toggle'
  | 'record.toggle'
  | 'replay.save'
  | 'virtualcam.toggle'
  | 'scene.set'
  | 'mic.toggle';

export type ObsUnavailableReason = 'disabled' | 'not_running' | 'auth_failed';

export type ObsState = {
  available: boolean;
  /** Why OBS can't be controlled, when `available` is false. */
  reason?: ObsUnavailableReason;
  streaming: boolean;
  recording: boolean;
  currentScene: string;
  scenes: string[];
  inputs: { name: string; muted: boolean }[];
  /** How long the stream has run, in ms, while it is on. Null when off or not reported. */
  streamMs: number | null;
  recordMs: number | null;
  recordPaused: boolean;
  /** Null when OBS can't say (or an older PC doesn't report it). */
  virtualCam: boolean | null;
  replayBuffer: boolean | null;
  /** The input OBS uses as the microphone. Its mute state is in `inputs`. */
  micInput: string | null;
};

const REASONS: readonly unknown[] = ['disabled', 'not_running', 'auth_failed'];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isName = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

const readMs = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;

const readFlag = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

/** Reads the PC's OBS state, dropping malformed entries. Null when it is not usable at all. */
export const parseObsState = (payload: unknown): ObsState | null => {
  if (!isObject(payload) || typeof payload.available !== 'boolean') return null;
  const scenes = Array.isArray(payload.scenes) ? payload.scenes.filter(isName) : [];
  const inputs = (Array.isArray(payload.inputs) ? payload.inputs : [])
    .filter((input): input is Record<string, unknown> => isObject(input) && isName(input.name))
    .map((input) => ({ name: input.name as string, muted: input.muted === true }));
  return {
    available: payload.available,
    ...(REASONS.includes(payload.reason) ? { reason: payload.reason as ObsUnavailableReason } : {}),
    streaming: payload.streaming === true,
    recording: payload.recording === true,
    currentScene: isName(payload.currentScene) ? payload.currentScene : '',
    scenes,
    inputs,
    streamMs: readMs(payload.streamMs),
    recordMs: readMs(payload.recordMs),
    recordPaused: payload.recordPaused === true,
    virtualCam: readFlag(payload.virtualCam),
    replayBuffer: readFlag(payload.replayBuffer),
    micInput: isName(payload.micInput) ? payload.micInput : null
  };
};

const OBS_ERROR_PREFIX = 'obs_';

/** Errors from OBS requests carry an `obs_` code. */
export const isObsErrorCode = (code: string | undefined): boolean =>
  typeof code === 'string' && code.startsWith(OBS_ERROR_PREFIX);

/** An OBS error must not end the app list loading or become the app list's error. */
export const errorEndsAppsLoading = (code: string | undefined): boolean => !isObsErrorCode(code);
