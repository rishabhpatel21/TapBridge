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
  isPackaged: () => boolean;
  getInsecureDevOverride: () => boolean;
  setInsecureDevOverride: (value: boolean) => void;
  /** Restarts the server process and waits for its control channel. */
  restartServer: () => Promise<void>;
  enrichState?: typeof enrichStateWithQr;
};

export type IpcHandler = (...args: unknown[]) => Promise<unknown> | unknown;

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
    async (sessionId?: unknown): Promise<unknown> => {
      let sid: string;
      try {
        sid = validateSessionId(sessionId);
      } catch (err) {
        return { ok: false, error: errorMessage(err, 'Invalid session ID') };
      }
      return deps.pairingGuard.runOnce(sid, () =>
        deps.sendControlRequest({ action, sessionId: sid })
      );
    };

  return {
    'tapbridge:open-main': () => {
      deps.showMainWindow();
      return { ok: true };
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
      return deps.sendControlRequest({
        action: 'settings.update',
        settings: {
          pairingEnabled: typeof s.pairingEnabled === 'boolean' ? s.pairingEnabled : undefined,
          pairingTtlMs: clampedTtl
        }
      });
    }
  };
};
