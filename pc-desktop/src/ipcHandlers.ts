import {
  DesktopStatePayload,
  PairingActionGuard,
  clampPairingTtlMs,
  enrichStateWithQr,
  validateDeviceId,
  validateDeviceRenameInput,
  validateSessionId
} from './desktopBridge';

export type ControlResult = { ok: boolean; data?: unknown; error?: string };

export type IpcHandlerDeps = {
  sendControlRequest: (payload: Record<string, unknown>) => Promise<ControlResult>;
  pairingGuard: PairingActionGuard;
  getLastState: () => DesktopStatePayload | null;
  setLastState: (state: DesktopStatePayload) => void;
  buildFallbackState: (status: DesktopStatePayload['serverStatus']) => DesktopStatePayload;
  pushStateToRenderer: (state: DesktopStatePayload) => void;
  showMainWindow: () => void;
  setTrayPinned: (pinned: boolean) => void;
  isPackaged: () => boolean;
  getInsecureDevOverride: () => boolean;
  setInsecureDevOverride: (value: boolean) => void;
  /** Restarts the server process and waits for its control channel. */
  restartServer: () => Promise<void>;
  /** Opens the log folder in the file manager. Resolves to an error message, or '' on success. */
  openLogsFolder: () => Promise<string>;
  enrichState?: typeof enrichStateWithQr;
};

export type IpcHandler = (...args: unknown[]) => Promise<unknown> | unknown;

const SYSTEM_ACTION_GROUPS = ['media', 'volume', 'power', 'apps', 'windows'] as const;

/** Keeps only known groups with boolean values; throws on anything else. */
const validateSystemActionsInput = (value: unknown): Record<string, boolean> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid phone action settings');
  }
  const result: Record<string, boolean> = {};
  for (const [key, setting] of Object.entries(value)) {
    if (
      !(SYSTEM_ACTION_GROUPS as readonly string[]).includes(key) ||
      typeof setting !== 'boolean'
    ) {
      throw new Error('Invalid phone action settings');
    }
    result[key] = setting;
  }
  return result;
};

const OBS_MIN_PORT = 1024;
const OBS_MAX_PORT = 65_535;
const OBS_MAX_PASSWORD_LENGTH = 256;

export type ObsConfigureInput = { enabled: boolean; port: number; password?: string };

/**
 * Keeps only the three known fields. The error text never includes the input, because the
 * password is part of it.
 */
export const validateObsConfigureInput = (value: unknown): ObsConfigureInput => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid OBS settings');
  }
  const { enabled, port, password } = value as Record<string, unknown>;
  if (typeof enabled !== 'boolean') throw new Error('OBS control must be turned on or off');
  if (
    typeof port !== 'number' ||
    !Number.isInteger(port) ||
    port < OBS_MIN_PORT ||
    port > OBS_MAX_PORT
  ) {
    throw new Error(`The OBS port must be a whole number from ${OBS_MIN_PORT} to ${OBS_MAX_PORT}`);
  }
  if (
    password !== undefined &&
    (typeof password !== 'string' || password.length > OBS_MAX_PASSWORD_LENGTH)
  ) {
    throw new Error(
      `The OBS password must be text of at most ${OBS_MAX_PASSWORD_LENGTH} characters`
    );
  }
  return { enabled, port, password };
};

const MEDIA_COMMANDS = ['play_pause', 'play', 'pause', 'next', 'previous'] as const;
const MAX_PLAYER_ID_LENGTH = 256;

/** A player id as the PC reported it: a non-empty string of bounded length. */
export const validatePlayerId = (value: unknown): string => {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_PLAYER_ID_LENGTH) {
    throw new Error('Invalid media player');
  }
  return value;
};

export const validateMediaCommand = (value: unknown): (typeof MEDIA_COMMANDS)[number] => {
  if (typeof value !== 'string' || !(MEDIA_COMMANDS as readonly string[]).includes(value)) {
    throw new Error('Invalid media command');
  }
  return value as (typeof MEDIA_COMMANDS)[number];
};

export const validateVolumeLevel = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 100) {
    throw new Error('Invalid volume level');
  }
  return value;
};

const errorMessage = (err: unknown, fallback: string): string =>
  err instanceof Error ? err.message : fallback;

/**
 * Builds every `tapbridge:*` handler. Every argument from the renderer is treated as
 * untrusted and validated here before it reaches the server control channel.
 */
export const createIpcHandlers = (deps: IpcHandlerDeps): Record<string, IpcHandler> => {
  const enrich = deps.enrichState ?? enrichStateWithQr;

  const deviceAction =
    (action: string, failure: string) =>
    async (deviceId?: unknown): Promise<unknown> => {
      try {
        const validId = validateDeviceId(deviceId);
        return await deps.sendControlRequest({ action, deviceId: validId });
      } catch (err) {
        return { ok: false, error: errorMessage(err, failure) };
      }
    };

  const pairingDecision =
    (action: 'pairing.approve' | 'pairing.reject') =>
    async (sessionId?: unknown, replaceDeviceId?: unknown): Promise<unknown> => {
      let sid: string;
      let replaceId: string | undefined;
      try {
        sid = validateSessionId(sessionId);
        if (
          action === 'pairing.approve' &&
          replaceDeviceId !== undefined &&
          replaceDeviceId !== null
        ) {
          replaceId = validateDeviceId(replaceDeviceId);
        }
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Invalid session ID') };
      }
      return deps.pairingGuard.runOnce(sid, () =>
        deps.sendControlRequest(
          replaceId
            ? { action, sessionId: sid, replaceDeviceId: replaceId }
            : { action, sessionId: sid }
        )
      );
    };

  return {
    'tapbridge:open-main': () => {
      deps.showMainWindow();
      return { ok: true };
    },

    'tapbridge:tray-set-pinned': (pinned?: unknown) => {
      if (typeof pinned !== 'boolean') return { ok: false, error: 'Invalid pin value' };
      deps.setTrayPinned(pinned);
      return { ok: true };
    },

    'tapbridge:media-list': () => deps.sendControlRequest({ action: 'media.list' }),

    'tapbridge:media-control': async (playerId?: unknown, command?: unknown) => {
      try {
        return await deps.sendControlRequest({
          action: 'media.control',
          playerId: validatePlayerId(playerId),
          command: validateMediaCommand(command)
        });
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Invalid media request') };
      }
    },

    'tapbridge:volume-get': () => deps.sendControlRequest({ action: 'volume.get' }),

    'tapbridge:volume-set': async (level?: unknown) => {
      try {
        return await deps.sendControlRequest({
          action: 'volume.set',
          level: validateVolumeLevel(level)
        });
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Invalid volume level') };
      }
    },

    'tapbridge:get-state': async () => {
      const res = await deps.sendControlRequest({ action: 'state.get' });
      if (res.ok && res.data) {
        const enriched = await enrich(res.data as DesktopStatePayload);
        deps.setLastState(enriched);
        return { ok: true, state: enriched };
      }
      return {
        ok: false,
        state: deps.getLastState() ?? deps.buildFallbackState('starting'),
        error: res.error
      };
    },

    'tapbridge:pairing-start': async (ttlMs?: unknown) => {
      let safeTtl: number | undefined;
      try {
        safeTtl = clampPairingTtlMs(ttlMs);
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Invalid pairing TTL') };
      }
      const res = await deps.sendControlRequest({ action: 'pairing.start', ttlMs: safeTtl });
      if (!res.ok) return res;
      const stateRes = await deps.sendControlRequest({ action: 'state.get' });
      if (stateRes.ok && stateRes.data) {
        deps.pushStateToRenderer(await enrich(stateRes.data as DesktopStatePayload));
      }
      return res;
    },

    'tapbridge:pairing-cancel': async (sessionId?: unknown) => {
      let sid: string | undefined;
      if (sessionId !== undefined && sessionId !== null && sessionId !== '') {
        try {
          sid = validateSessionId(sessionId);
        } catch (err) {
          return { ok: false, error: errorMessage(err, 'Invalid session ID') };
        }
      }
      return deps.sendControlRequest({ action: 'pairing.cancel', sessionId: sid });
    },

    'tapbridge:pairing-approve': pairingDecision('pairing.approve'),
    'tapbridge:pairing-reject': pairingDecision('pairing.reject'),

    'tapbridge:devices-rename': async (deviceId?: unknown, name?: unknown) => {
      try {
        const validated = validateDeviceRenameInput(String(deviceId ?? ''), String(name ?? ''));
        return await deps.sendControlRequest({ action: 'devices.rename', ...validated });
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Invalid input') };
      }
    },

    'tapbridge:devices-revoke': deviceAction('devices.revoke', 'Invalid device ID'),
    'tapbridge:devices-delete': deviceAction('devices.delete', 'Invalid device ID'),
    'tapbridge:devices-rotate': deviceAction('devices.rotate_credential', 'Invalid device ID'),

    'tapbridge:settings-update': async (settings?: unknown) => {
      if (!settings || typeof settings !== 'object') {
        return { ok: false, error: 'Invalid settings' };
      }
      const s = settings as Record<string, unknown>;
      if (typeof s.insecureDevTransport === 'boolean') {
        if (s.insecureDevTransport && deps.isPackaged()) {
          return {
            ok: false,
            error: 'Insecure ws:// dev transport is disabled in packaged production builds'
          };
        }
        if (s.insecureDevTransport !== deps.getInsecureDevOverride()) {
          deps.setInsecureDevOverride(s.insecureDevTransport);
          await deps.restartServer();
          return { ok: true, restarted: true };
        }
      }
      let clampedTtl: number | undefined;
      try {
        clampedTtl = clampPairingTtlMs(s.pairingTtlMs);
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Invalid pairing TTL') };
      }
      let systemActions: Record<string, boolean> | undefined;
      if (s.systemActions !== undefined) {
        try {
          systemActions = validateSystemActionsInput(s.systemActions);
        } catch (err) {
          return { ok: false, error: errorMessage(err, 'Invalid phone action settings') };
        }
      }
      return deps.sendControlRequest({
        action: 'settings.update',
        settings: {
          pairingEnabled: typeof s.pairingEnabled === 'boolean' ? s.pairingEnabled : undefined,
          pairingTtlMs: clampedTtl,
          systemActions
        }
      });
    },

    'tapbridge:obs-configure': async (input?: unknown) => {
      try {
        const valid = validateObsConfigureInput(input);
        return await deps.sendControlRequest({ action: 'obs.configure', ...valid });
      } catch (err) {
        // The message comes from validation or from the server's own plain replies.
        return { ok: false, error: errorMessage(err, 'Could not save the OBS settings') };
      }
    },

    'tapbridge:obs-test': async () => {
      try {
        const res = await deps.sendControlRequest({ action: 'obs.test' });
        const data = res.data as { ok?: unknown; message?: unknown } | undefined;
        if (res.ok && typeof data?.ok === 'boolean' && typeof data.message === 'string') {
          return { ok: data.ok, message: data.message };
        }
      } catch {
        // Fall through to the plain message below.
      }
      return { ok: false, message: 'TapBridge could not test the connection to OBS' };
    },

    'tapbridge:logs-open': async () => {
      try {
        const failure = await deps.openLogsFolder();
        return failure ? { ok: false, error: failure } : { ok: true };
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Could not open the logs folder') };
      }
    }
  };
};
