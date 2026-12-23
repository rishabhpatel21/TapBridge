import { OBS_DEFAULT_PORT, ObsAuthError, ObsClient, ObsUnconfirmedError } from './obsClient';

/**
 * OBS control for paired phones. The phone picks from a fixed list of actions; a scene or input
 * name is only used after it is found in the list OBS itself just reported. The OBS WebSocket
 * password stays in the encrypted vault and is never sent to a phone or written to a log.
 */
export const OBS_ACTIONS = [
  'stream.toggle',
  'record.toggle',
  'replay.save',
  'virtualcam.toggle',
  'scene.set',
  'mic.toggle'
] as const;

export type ObsAction = (typeof OBS_ACTIONS)[number];

export const OBS_PASSWORD_KEY = 'obs.password';
/** Stops a double tap from starting and then ending a stream. */
export const OBS_STREAM_COOLDOWN_MS = 2_000;
export const MAX_OBS_TARGET_LENGTH = 200;
const OBS_RETRY_BASE_MS = 1_000;
const OBS_RETRY_MAX_MS = 30_000;
const MAX_LISTED_SCENES = 100;
const MAX_LISTED_INPUTS = 50;
/** Bounds how many inputs are asked for a mute state in one read. */
const MAX_MUTE_QUERIES = 200;
/** The quietest level a phone can set, and what OBS's "-inf" is reported as. */
export const OBS_MIN_VOLUME_DB = -100;
export const OBS_MAX_VOLUME_DB = 0;
const MIN_OBS_PORT = 1024;
const MAX_OBS_PORT = 65_535;

export type ObsSettings = { enabled: boolean; port: number };
export const DEFAULT_OBS_SETTINGS: ObsSettings = { enabled: false, port: OBS_DEFAULT_PORT };

export type ObsUnavailableReason = 'disabled' | 'not_running' | 'auth_failed';

/** `volumeDb` is null when OBS could not say for this one input. It is never infinite. */
export type ObsInput = { name: string; muted: boolean; volumeDb: number | null };

export type ObsState = {
  available: boolean;
  reason?: ObsUnavailableReason;
  streaming: boolean;
  recording: boolean;
  currentScene: string;
  scenes: string[];
  /** Inputs that can be muted. Sources without audio are left out. */
  inputs: ObsInput[];
  /** How long the stream has run, in ms, while it is on. Null otherwise. */
  streamMs: number | null;
  /** How long the recording has run, in ms, while it is on. Null otherwise. */
  recordMs: number | null;
  recordPaused: boolean;
  /** Null when OBS can't say, for example before the output exists. */
  virtualCam: boolean | null;
  replayBuffer: boolean | null;
  /** The input OBS uses as the microphone, one that is also listed in `inputs`. */
  micInput: string | null;
};

export type ObsStateOptions = {
  /** A person's tap on Try again: skip the reconnect wait that polling keeps. */
  retry?: boolean;
};

export type ObsResult =
  | { ok: true; message: string }
  | {
      ok: false;
      code:
        | ObsUnavailableReason
        | 'unknown_target'
        | 'cooldown'
        | 'failed'
        | 'not_allowed'
        | 'unconfirmed';
      message: string;
    };

export type ObsController = {
  /** Never rejects. When OBS can't be reached, `available` is false and `reason` says why. */
  state(options?: ObsStateOptions): Promise<ObsState>;
  /**
   * `isAllowed` is checked right before the mutating request goes out, so a phone revoked while
   * the connection or target was being checked changes nothing in OBS.
   */
  run(action: ObsAction, target?: string, isAllowed?: () => boolean): Promise<ObsResult>;
  /**
   * Sets one input's volume in dB. The input must be in the list OBS just reported, OBS control
   * must still be on, and `isAllowed` must still be true right before the request goes out.
   * Unlike `run`, it never forces a reconnect, so a drag against a closed OBS stays cheap.
   */
  setVolume(input: string, db: number, isAllowed?: () => boolean): Promise<ObsResult>;
  /**
   * Checks the saved port and password with a short-lived client of its own, even while OBS
   * control is off. It never touches the shared connection and never rejects. The message is
   * plain text for the owner and never contains the password or a raw error.
   */
  test(): Promise<ObsTestResult>;
  /** Drops the connection so a changed port, password or on/off choice takes effect. */
  reset(): void;
  close(): void;
};

export type ObsTestResult = { ok: boolean; message: string };

export type ObsClientLike = Pick<ObsClient, 'connected' | 'connect' | 'request' | 'close'>;

export type ObsControllerDeps = {
  getSettings: () => ObsSettings;
  getPassword: () => string | undefined;
  createClient?: (options: { port: number; password?: string }) => ObsClientLike;
  now?: () => number;
  onFailure?: (failure: { step: string; message: string }) => void;
};

export const isObsAction = (value: unknown): value is ObsAction =>
  typeof value === 'string' && (OBS_ACTIONS as readonly string[]).includes(value);

export const obsActionNeedsTarget = (action: ObsAction): boolean =>
  action === 'scene.set' || action === 'mic.toggle';

export const isValidVolumeDb = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= OBS_MIN_VOLUME_DB &&
  value <= OBS_MAX_VOLUME_DB;

export const isValidObsPort = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= MIN_OBS_PORT &&
  value <= MAX_OBS_PORT;

const REASON_MESSAGES: Record<ObsUnavailableReason, string> = {
  disabled: 'OBS control is turned off on the PC',
  not_running: "OBS isn't running or its WebSocket server is off",
  auth_failed: 'OBS refused the WebSocket password saved on the PC'
};

const FAILURE_MESSAGES: Record<ObsAction, string> = {
  'stream.toggle': 'OBS could not start or stop the stream',
  'record.toggle': 'OBS could not start or stop recording',
  'replay.save': 'OBS could not save the replay. Is the replay buffer running?',
  'virtualcam.toggle': 'OBS could not start or stop the virtual camera',
  'scene.set': 'OBS could not switch the scene',
  'mic.toggle': 'OBS could not mute or unmute that input'
};

const VOLUME_FAILURE_MESSAGE = 'OBS could not change the volume of that input';
const UNCONFIRMED_MESSAGE = "OBS didn't confirm that. Check OBS before you try again.";
const MIC_SLOTS = ['mic1', 'mic2', 'mic3', 'mic4'] as const;

const unavailable = (reason: ObsUnavailableReason): ObsState => ({
  available: false,
  reason,
  streaming: false,
  recording: false,
  currentScene: '',
  scenes: [],
  inputs: [],
  streamMs: null,
  recordMs: null,
  recordPaused: false,
  virtualCam: null,
  replayBuffer: null,
  micInput: null
});

const refused = (reason: ObsUnavailableReason): ObsResult => ({
  ok: false,
  code: reason,
  message: REASON_MESSAGES[reason]
});

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : 'Unknown error';

const readNames = (list: unknown, key: string, max = Number.POSITIVE_INFINITY): string[] =>
  (Array.isArray(list) ? list : [])
    .map((entry) => (entry as Record<string, unknown> | null)?.[key])
    .filter((name): name is string => typeof name === 'string' && name.length > 0)
    .slice(0, max);

const listScenes = async (client: ObsClientLike) => {
  const data = await client.request<{ currentProgramSceneName?: unknown; scenes?: unknown }>(
    'GetSceneList'
  );
  return {
    current: typeof data.currentProgramSceneName === 'string' ? data.currentProgramSceneName : '',
    names: readNames(data.scenes, 'sceneName')
  };
};

const listInputNames = async (client: ObsClientLike): Promise<string[]> => {
  const data = await client.request<{ inputs?: unknown }>('GetInputList');
  return readNames(data.inputs, 'inputName');
};

/**
 * OBS has no "audio inputs" list: asking a source without audio for its mute state fails. That
 * failure means "no audio" only while OBS is still connected; a lost connection is rethrown.
 */
const readMuted = async (client: ObsClientLike, name: string): Promise<boolean | null> => {
  try {
    const reply = await client.request<{ inputMuted?: unknown }>('GetInputMute', {
      inputName: name
    });
    return reply.inputMuted === true;
  } catch (error) {
    if (!client.connected) throw error;
    return null;
  }
};

/**
 * An input's level in dB. OBS reports silence as -inf, which JSON cannot carry, so a number that
 * is not usable becomes the quietest level. Null means OBS gave no number at all.
 */
const toVolumeDb = (value: unknown): number | null => {
  if (typeof value !== 'number') return null;
  if (!Number.isFinite(value)) return OBS_MIN_VOLUME_DB;
  return Math.max(OBS_MIN_VOLUME_DB, value);
};

/** Null when OBS fails for this one input. A lost connection is rethrown. */
const readVolumeDb = (client: ObsClientLike, name: string): Promise<number | null> =>
  readOptional(client, async () => {
    const reply = await client.request<{ inputVolumeDb?: unknown }>('GetInputVolume', {
      inputName: name
    });
    return toVolumeDb(reply.inputVolumeDb);
  });

/** Null for a source without audio. */
const readInput = async (client: ObsClientLike, name: string): Promise<ObsInput | null> => {
  const muted = await readMuted(client, name);
  if (muted === null) return null;
  return { name, muted, volumeDb: await readVolumeDb(client, name) };
};

const listMutableInputs = async (client: ObsClientLike): Promise<ObsInput[]> => {
  const names = (await listInputNames(client)).slice(0, MAX_MUTE_QUERIES);
  const inputs = await Promise.all(names.map((name) => readInput(client, name)));
  return inputs.filter((input): input is ObsInput => input !== null);
};

type OutputStatus = { outputActive?: unknown; outputDuration?: unknown; outputPaused?: unknown };

/** How long an output has run. Only meaningful while it is on, and only a sane number counts. */
const readDuration = (status: OutputStatus): number | null =>
  status.outputActive === true &&
  typeof status.outputDuration === 'number' &&
  Number.isFinite(status.outputDuration) &&
  status.outputDuration >= 0
    ? Math.round(status.outputDuration)
    : null;

/**
 * Some requests are refused while the feature is off (the replay buffer, the virtual camera).
 * That is "unknown" while OBS is still connected; a lost connection is rethrown.
 */
const readOptional = async <T>(
  client: ObsClientLike,
  read: () => Promise<T>
): Promise<T | null> => {
  try {
    return await read();
  } catch (error) {
    if (!client.connected) throw error;
    return null;
  }
};

const readOutputActive = (client: ObsClientLike, type: string): Promise<boolean | null> =>
  readOptional(client, async () => {
    const reply = await client.request<{ outputActive?: unknown }>(type);
    return typeof reply.outputActive === 'boolean' ? reply.outputActive : null;
  });

/** The first of OBS's four mic slots that is a real input with audio, and its mute state. */
const findMic = async (client: ObsClientLike): Promise<ObsInput | null> => {
  const special = await readOptional(client, () =>
    client.request<Record<string, unknown>>('GetSpecialInputs')
  );
  if (!special) return null;
  for (const slot of MIC_SLOTS) {
    const name = special[slot];
    if (typeof name !== 'string' || name.length === 0) continue;
    const input = await readInput(client, name);
    if (input) return input;
  }
  return null;
};

/** Caps the list but keeps the mic in it, so its mute state is never missing. */
const withMic = (inputs: ObsInput[], mic: ObsInput | null): ObsInput[] => {
  const capped = inputs.slice(0, MAX_LISTED_INPUTS);
  if (!mic || capped.some((input) => input.name === mic.name)) return capped;
  return [...capped.slice(0, MAX_LISTED_INPUTS - 1), mic];
};

const formatObsVersion = (value: unknown): string | null => {
  const match = typeof value === 'string' ? /^(\d+)\.(\d+)/.exec(value) : null;
  return match ? `${match[1]}.${match[2]}` : null;
};

const describeConnected = (version: unknown, sceneCount: number): string => {
  const shown = formatObsVersion(version);
  const scenes = `${sceneCount} ${sceneCount === 1 ? 'scene' : 'scenes'} found`;
  return ['Connected', shown ? `OBS ${shown}` : null, scenes].filter(Boolean).join(' · ');
};

const describeTestFailure = (error: unknown, port: number): string =>
  error instanceof ObsAuthError
    ? 'OBS refused the connection. Check the WebSocket password and try again.'
    : `TapBridge can't reach OBS on port ${port}. Open OBS and turn on its WebSocket server.`;

const sendAction = (client: ObsClientLike, action: ObsAction, target: string): Promise<unknown> => {
  switch (action) {
    case 'stream.toggle':
      return client.request('ToggleStream');
    case 'record.toggle':
      return client.request('ToggleRecord');
    case 'replay.save':
      return client.request('SaveReplayBuffer');
    case 'virtualcam.toggle':
      return client.request('ToggleVirtualCam');
    case 'scene.set':
      return client.request('SetCurrentProgramScene', { sceneName: target });
    case 'mic.toggle':
      return client.request('ToggleInputMute', { inputName: target });
  }
};

type Connection = { ok: true; client: ObsClientLike } | { ok: false; reason: ObsUnavailableReason };

export const createObsController = (deps: ObsControllerDeps): ObsController => {
  const now = deps.now ?? Date.now;
  const createClient = deps.createClient ?? ((options) => new ObsClient(options));

  let client: ObsClientLike | null = null;
  let connecting: Promise<Connection> | null = null;
  let failedAttempts = 0;
  let retryAt = 0;
  let lastReason: ObsUnavailableReason = 'not_running';
  let lastStreamToggleAt = Number.NEGATIVE_INFINITY;

  const reset = () => {
    client?.close();
    client = null;
    connecting = null;
    failedAttempts = 0;
    retryAt = 0;
  };

  const openClient = async (): Promise<Connection> => {
    client?.close();
    const next = createClient({ port: deps.getSettings().port, password: deps.getPassword() });
    client = next;
    try {
      await next.connect();
      if (client !== next) {
        next.close();
        return { ok: false, reason: 'not_running' };
      }
      failedAttempts = 0;
      retryAt = 0;
      return { ok: true, client: next };
    } catch (error) {
      const reason = error instanceof ObsAuthError ? 'auth_failed' : 'not_running';
      if (client === next) {
        // Only the first failure in a row is reported: a phone polls every few seconds.
        if (failedAttempts === 0) deps.onFailure?.({ step: 'connect', message: errorText(error) });
        retryAt = now() + Math.min(OBS_RETRY_BASE_MS * 2 ** failedAttempts, OBS_RETRY_MAX_MS);
        failedAttempts += 1;
        lastReason = reason;
      }
      return { ok: false, reason };
    }
  };

  /** `force` skips the retry wait, for a person's tap rather than a background poll. */
  const connect = async (force: boolean): Promise<Connection> => {
    if (!deps.getSettings().enabled) return { ok: false, reason: 'disabled' };
    if (client?.connected) return { ok: true, client };
    if (!connecting) {
      if (!force && now() < retryAt) return { ok: false, reason: lastReason };
      const attempt = openClient().finally(() => {
        if (connecting === attempt) connecting = null;
      });
      connecting = attempt;
    }
    return connecting;
  };

  const state = async (options: ObsStateOptions = {}): Promise<ObsState> => {
    const connection = await connect(options.retry === true);
    if (!connection.ok) return unavailable(connection.reason);
    const active = connection.client;
    try {
      const [stream, record, scenes, inputs, virtualCam, replayBuffer, mic] = await Promise.all([
        active.request<OutputStatus>('GetStreamStatus'),
        active.request<OutputStatus>('GetRecordStatus'),
        listScenes(active),
        listMutableInputs(active),
        readOutputActive(active, 'GetVirtualCamStatus'),
        readOutputActive(active, 'GetReplayBufferStatus'),
        findMic(active)
      ]);
      return {
        available: true,
        streaming: stream.outputActive === true,
        recording: record.outputActive === true,
        currentScene: scenes.current,
        scenes: scenes.names.slice(0, MAX_LISTED_SCENES),
        inputs: withMic(inputs, mic),
        streamMs: readDuration(stream),
        recordMs: readDuration(record),
        recordPaused: record.outputActive === true && record.outputPaused === true,
        virtualCam,
        replayBuffer,
        micInput: mic?.name ?? null
      };
    } catch (error) {
      deps.onFailure?.({ step: 'state', message: errorText(error) });
      return unavailable('not_running');
    }
  };

  const targetExists = async (active: ObsClientLike, action: ObsAction, target: string) => {
    if (action === 'scene.set') return (await listScenes(active)).names.includes(target);
    if (!(await listInputNames(active)).includes(target)) return false;
    return (await readMuted(active, target)) !== null;
  };

  const run = async (
    action: ObsAction,
    target?: string,
    isAllowed?: () => boolean
  ): Promise<ObsResult> => {
    const connection = await connect(true);
    if (!connection.ok) return refused(connection.reason);
    const active = connection.client;
    try {
      if (
        obsActionNeedsTarget(action) &&
        !(target && (await targetExists(active, action, target)))
      ) {
        return {
          ok: false,
          code: 'unknown_target',
          message: 'OBS no longer has that scene or input'
        };
      }
      if (isAllowed && !isAllowed()) {
        return {
          ok: false,
          code: 'not_allowed',
          message: 'This phone is no longer allowed to control the PC'
        };
      }
      if (action === 'stream.toggle') {
        if (now() - lastStreamToggleAt < OBS_STREAM_COOLDOWN_MS) {
          return { ok: false, code: 'cooldown', message: 'Please wait a moment and try again' };
        }
        lastStreamToggleAt = now();
      }
    } catch (error) {
      deps.onFailure?.({ step: action, message: errorText(error) });
      if (!active.connected) return refused('not_running');
      return { ok: false, code: 'failed', message: FAILURE_MESSAGES[action] };
    }
    try {
      await sendAction(active, action, target ?? '');
      return { ok: true, message: 'Done' };
    } catch (error) {
      deps.onFailure?.({ step: action, message: errorText(error) });
      if (error instanceof ObsUnconfirmedError) {
        return { ok: false, code: 'unconfirmed', message: UNCONFIRMED_MESSAGE };
      }
      if (!active.connected) return refused('not_running');
      return { ok: false, code: 'failed', message: FAILURE_MESSAGES[action] };
    }
  };

  const setVolume = async (
    input: string,
    db: number,
    isAllowed?: () => boolean
  ): Promise<ObsResult> => {
    if (!isValidVolumeDb(db) || input.length === 0 || input.length > MAX_OBS_TARGET_LENGTH) {
      return { ok: false, code: 'failed', message: 'That volume is not valid' };
    }
    const connection = await connect(false);
    if (!connection.ok) return refused(connection.reason);
    const active = connection.client;
    try {
      if (!(await targetExists(active, 'mic.toggle', input))) {
        return { ok: false, code: 'unknown_target', message: 'OBS no longer has that input' };
      }
      if (isAllowed && !isAllowed()) {
        return {
          ok: false,
          code: 'not_allowed',
          message: 'This phone is no longer allowed to control the PC'
        };
      }
      if (!deps.getSettings().enabled) return refused('disabled');
      await active.request('SetInputVolume', { inputName: input, inputVolumeDb: db });
      return { ok: true, message: 'Done' };
    } catch (error) {
      deps.onFailure?.({ step: 'volume', message: errorText(error) });
      if (error instanceof ObsUnconfirmedError) {
        return { ok: false, code: 'unconfirmed', message: UNCONFIRMED_MESSAGE };
      }
      if (!active.connected) return refused('not_running');
      return { ok: false, code: 'failed', message: VOLUME_FAILURE_MESSAGE };
    }
  };

  const test = async (): Promise<ObsTestResult> => {
    const port = deps.getSettings().port;
    let probe: ObsClientLike | null = null;
    try {
      probe = createClient({ port, password: deps.getPassword() });
      await probe.connect();
      const version = await probe.request<{ obsVersion?: unknown }>('GetVersion');
      const scenes = await listScenes(probe);
      return { ok: true, message: describeConnected(version.obsVersion, scenes.names.length) };
    } catch (error) {
      deps.onFailure?.({ step: 'test', message: errorText(error) });
      return { ok: false, message: describeTestFailure(error, port) };
    } finally {
      probe?.close();
    }
  };

  return { state, run, setVolume, test, reset, close: reset };
};

export const MAX_OBS_PASSWORD_LENGTH = 256;

export type ObsConfigureInput = { enabled: boolean; port: number; password?: string };

/** Checks an obs.configure request again on the server side. The error never echoes input. */
export const parseObsConfigure = (
  value: { enabled?: unknown; port?: unknown; password?: unknown } | null
): { ok: true; input: ObsConfigureInput } | { ok: false; error: string } => {
  if (typeof value?.enabled !== 'boolean') {
    return { ok: false, error: 'OBS control must be turned on or off' };
  }
  if (!isValidObsPort(value.port)) {
    return { ok: false, error: 'The OBS port must be a whole number from 1024 to 65535' };
  }
  const { password } = value;
  if (
    password !== undefined &&
    (typeof password !== 'string' || password.length > MAX_OBS_PASSWORD_LENGTH)
  ) {
    return {
      ok: false,
      error: `The OBS password must be text of at most ${MAX_OBS_PASSWORD_LENGTH} characters`
    };
  }
  return { ok: true, input: { enabled: value.enabled, port: value.port, password } };
};
