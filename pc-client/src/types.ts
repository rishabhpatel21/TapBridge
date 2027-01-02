import type { SystemAction, SystemActionsConfig } from './systemActions';
import type { MediaCommand, MediaPlayer } from './mediaSessions';
import type { RunningApp, RunningAppAction, RunningAppResultCode } from './appWindows';
import type { ObsAction, ObsState } from './obsActions';
import type { PlaceRequest, PlaceResultCode } from './placementTypes';
import { DevicePlatform, PairedDeviceRecord } from './deviceRegistry';
import { PublicPairingStatus } from './pairingManager';

export type { RunningApp, RunningAppAction, RunningAppResultCode } from './appWindows';

/** One screen of the PC, in physical pixels. Number 1 is the main screen. */
export type Screen = {
  id: string;
  number: number;
  main: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type LauncherKind = 'app' | 'website';

export type LauncherItem = {
  id: string;
  name: string;
  kind: LauncherKind;
  target: string;
  args?: string[];
};

export type DiscoveredApp = {
  id: string;
  name: string;
  target: string;
  icon?: {
    dataUri?: string;
  };
};

export type ServerConfig = {
  port: number;
  allowUnregistered?: boolean;
  allowUnregisteredWebsites?: boolean;
  allowPrivateNetworkWebsites?: boolean;
  /** Which built-in PC actions phones may trigger. Lock and sleep are off by default. */
  systemActions?: SystemActionsConfig;
  insecureDevTransport?: boolean;
  pairingTtlMs?: number;
  pairingEnabled?: boolean;
  dataDir?: string;
  launchers: LauncherItem[];
  authToken?: string;
  tls?: {
    keyPath: string;
    certPath: string;
    caPath?: string;
  };
  security?: {
    maxMessageBytes?: number;
    rateLimitWindowMs?: number;
    rateLimitMaxMessages?: number;
    maxInvalidMessages?: number;
    authTimeoutMs?: number;
    maxGlobalConnections?: number;
    maxConnectionsPerIp?: number;
    maxConnectionsPerDevice?: number;
  };
};

export type ClientMessage =
  | { type: 'ping' }
  | {
      type: 'pairing.request';
      payload: {
        protocolVersion: number;
        sessionId: string;
        challenge: string;
        deviceName: string;
        devicePlatform: DevicePlatform;
        deviceFingerprint: string;
      };
    }
  | { type: 'pairing.code_start' }
  | {
      type: 'pairing.code_request';
      payload: {
        protocolVersion: number;
        sessionId: string;
        proof: string;
        deviceName: string;
        devicePlatform: DevicePlatform;
        deviceFingerprint: string;
      };
    }
  | {
      type: 'auth.response';
      payload: {
        deviceId: string;
        nonce: string;
        proof: string;
      };
    }
  | {
      type: 'launch';
      payload: {
        id?: string;
        name?: string;
        kind: LauncherKind;
        target?: string;
        /** Echoed on the `status` or `error` answer so the phone can match it to a tile. */
        requestId?: string;
        /** Where to put the launched window. Needs the owner's Move windows switch. */
        place?: PlaceRequest;
      };
    }
  | { type: 'list_apps'; payload?: { includeIcons?: boolean; refresh?: boolean } }
  | { type: 'list_running' }
  | { type: 'running.list' }
  | { type: 'screens.identify' }
  | {
      type: 'running.action';
      payload: { action: RunningAppAction; id: string; screenId?: string };
    }
  | { type: 'list_system_actions' }
  | { type: 'system_action'; payload: { action: SystemAction } }
  | { type: 'volume.get' }
  | { type: 'volume.set'; payload: { level: number } }
  | { type: 'media.list' }
  | { type: 'media.control'; payload: { playerId: string; command: MediaCommand } }
  | { type: 'media.seek'; payload: { playerId: string; positionSec: number } }
  | { type: 'media.subscribe' }
  | { type: 'media.unsubscribe' }
  | { type: 'obs.state'; payload?: { retry: true } }
  | { type: 'obs.action'; payload: { action: ObsAction; target?: string } }
  | { type: 'obs.volume'; payload: { input: string; db: number } };

export type LaunchOutcome = 'accepted' | 'failed' | 'unknown';

export type ServerMessage =
  | {
      type: 'connection.status';
      payload: {
        state: 'connected';
        pcId: string;
        pcName: string;
        certFingerprint: string;
        spkiPin: string;
        pinFormat: 'spki-sha256';
        protocolVersion: number;
        transport: 'wss' | 'ws-dev';
      };
    }
  | {
      type: 'auth.challenge';
      payload: {
        nonce: string;
        pcId: string;
        pcName: string;
        certFingerprint: string;
        spkiPin: string;
        pinFormat: 'spki-sha256';
        protocolVersion: number;
      };
    }
  | {
      type: 'auth.success';
      payload: {
        deviceId: string;
        deviceName: string;
        pcId: string;
        pcName: string;
        credentialVersion: number;
      };
    }
  | {
      type: 'auth.failed';
      payload: {
        code: 'rate_limited' | 'revoked' | 'auth_failed' | 'replay' | 'timeout';
        message: string;
      };
    }
  | {
      type: 'pairing.status';
      payload: {
        sessionId: string;
        state: string;
        message?: string;
      };
    }
  | {
      type: 'pairing.code_params';
      payload: { sessionId: string; salt: string; iterations: number };
    }
  | {
      type: 'pairing.complete';
      payload: {
        sessionId: string;
        deviceId: string;
        credential: string;
        pcId: string;
        pcName: string;
        certFingerprint: string;
        spkiPin: string;
        pinFormat: 'spki-sha256';
        protocolVersion: number;
      };
    }
  | {
      type: 'pairing.rejected' | 'pairing.expired' | 'pairing.cancelled';
      payload: {
        sessionId: string;
        message: string;
      };
    }
  | { type: 'pong'; payload: { ts: number } }
  | {
      type: 'status';
      payload: { ok: boolean; launchStatus?: LaunchOutcome; message?: string; requestId?: string };
    }
  | { type: 'error'; payload: { code?: string; message: string; requestId?: string } }
  | { type: 'apps'; payload: { apps: DiscoveredApp[]; iconsTotal?: number } }
  | { type: 'apps_changed'; payload?: { total?: number } }
  | {
      type: 'running';
      payload: { ids: string[]; manage?: { close: boolean; screens?: true; move?: boolean } };
    }
  | {
      type: 'running.apps';
      payload: { apps: RunningApp[]; close: boolean; move?: boolean; screens?: Screen[] };
    }
  | { type: 'screens.identify.result'; payload: { ok: boolean; message: string } }
  | {
      type: 'place.result';
      payload: { id: string; ok: boolean; code?: PlaceResultCode; message: string };
    }
  | {
      type: 'running.result';
      payload: {
        action: RunningAppAction;
        id: string;
        ok: boolean;
        code?: RunningAppResultCode;
        message: string;
      };
    }
  | { type: 'system_actions'; payload: { actions: SystemAction[] } }
  | { type: 'volume.level'; payload: { level: number | null; muted: boolean | null } }
  | { type: 'media.players'; payload: { players: MediaPlayer[]; push?: true } }
  | { type: 'obs.result'; payload: { action: ObsAction; ok: true } }
  | { type: 'obs.state'; payload: ObsState }
  | { type: 'app_icons'; payload: { icons: { id: string; dataUri: string }[] } }
  | { type: 'app_icons_done'; payload?: { total?: number } };

export type ActivityEntry = {
  id: string;
  ts: number;
  kind: 'pairing' | 'auth' | 'launch' | 'device' | 'security';
  message: string;
  deviceId?: string;
  deviceName?: string;
  outcome?: 'ok' | 'failed';
};

export type DesktopSettingsSnapshot = {
  pcId: string;
  pcName: string;
  certFingerprint: string;
  spkiPin: string;
  pinFormat: 'spki-sha256';
  transportMode: 'wss' | 'ws-dev';
  pairingEnabled: boolean;
  pairingTtlMs: number;
  /** Which phone action groups are on. Media and volume default on, power off. */
  systemActions: {
    media: boolean;
    volume: boolean;
    power: boolean;
    apps: boolean;
    windows: boolean;
  };
  /** OBS control choices. The password is never included, only whether one is saved. */
  obs: { enabled: boolean; port: number; hasPassword: boolean };
  maxConnectionsPerDevice: number;
  maxGlobalConnections: number;
  secretStorageBackend: string;
  port: number;
  ips: string[];
};

export type ControlRequest =
  | { requestId: string; action: 'state.get' }
  | { requestId: string; action: 'pairing.start'; ttlMs?: number }
  | { requestId: string; action: 'pairing.cancel'; sessionId?: string }
  | { requestId: string; action: 'pairing.approve'; sessionId: string; replaceDeviceId?: string }
  | { requestId: string; action: 'pairing.reject'; sessionId: string }
  | { requestId: string; action: 'devices.list' }
  | { requestId: string; action: 'devices.rename'; deviceId: string; name: string }
  | { requestId: string; action: 'devices.revoke'; deviceId: string }
  | { requestId: string; action: 'devices.delete'; deviceId: string }
  | { requestId: string; action: 'devices.rotate_credential'; deviceId: string }
  | {
      requestId: string;
      action: 'settings.update';
      settings: {
        pairingEnabled?: boolean;
        pairingTtlMs?: number;
        insecureDevTransport?: boolean;
        systemActions?: SystemActionsConfig;
      };
    }
  | {
      requestId: string;
      action: 'obs.configure';
      enabled: boolean;
      port: number;
      /** Left out keeps the saved password, "" removes it, other text replaces it. */
      password?: string;
    }
  | { requestId: string; action: 'obs.test' }
  | { requestId: string; action: 'server.shutdown' }
  | { requestId: string; action: 'media.list' }
  | { requestId: string; action: 'media.control'; playerId: string; command: MediaCommand }
  | { requestId: string; action: 'volume.get' }
  | { requestId: string; action: 'volume.set'; level: number };

export type DesktopStateSnapshot = {
  serverStatus: 'starting' | 'running' | 'error' | 'stopped';
  errorMessage?: string;
  pairing: PublicPairingStatus;
  devices: PairedDeviceRecord[];
  connectedDeviceIds: string[];
  activity: ActivityEntry[];
  settings: DesktopSettingsSnapshot;
};
