import { LauncherKind } from './launcher';
import { LaunchOutcome } from './pairing';
import type { ObsAction, ObsState } from '../services/obsState';
import type { SystemAction } from '../services/systemActions';

export type AppEntry = {
  id: string;
  name: string;
  target: string;
  icon?: {
    dataUri?: string;
  };
};

export type WindowLayout = 'keep' | 'full' | 'left' | 'right';

export type PlaceResultCode =
  'moving_off' | 'no_window' | 'fullscreen' | 'screen_missing' | 'blocked' | 'failed';

/** The PC's answer to a launch with `place`. `id` is the launch payload id. */
export type PlaceResult = { id: string; ok: boolean; code?: PlaceResultCode; message: string };

export type LaunchMessage = {
  type: 'launch';
  payload: {
    id?: string;
    name?: string;
    kind: LauncherKind;
    target?: string;
    /** Made by the phone (1 to 64 of A-Z a-z 0-9 _ . : -). A new PC echoes it on the answer. */
    requestId?: string;
    /** Needs `manage.move` from the PC. Anything else makes the PC reject the message. */
    place?: { screenId: string; layout: WindowLayout };
  };
};

export type ListRunningMessage = {
  type: 'list_running';
};

export type RunningAppState = 'front' | 'open' | 'minimised';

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

export type RunningApp = {
  /** Identifies one program on the PC. Use it for actions and keys, never to find an icon. */
  id: string;
  /** The id of the app in the PC's app list that this program matches. Only for the icon. */
  appId?: string;
  name: string;
  state: RunningAppState;
  /** How many windows the app has open, at least 1. */
  windows: number;
  /** The screens its windows are on, the topmost window's first. Absent when unknown. */
  screenIds?: string[];
};

export type RunningAppAction = 'focus' | 'close' | 'force_close' | 'move';

export type RunningResultCode =
  | 'closing_off'
  | 'not_running'
  | 'still_open'
  | 'blocked'
  | 'cooldown'
  | 'failed'
  | 'moving_off'
  | 'fullscreen'
  | 'screen_missing';

export type RunningResult = {
  action: RunningAppAction;
  id: string;
  ok: boolean;
  code?: RunningResultCode;
  message: string;
};

/** Only sent when the last `running` message had `manage`. */
export type RunningListMessage = {
  type: 'running.list';
};

/** Only sent when the last `running` message had `manage.screens`. Older PCs drop the phone. */
export type ScreensIdentifyMessage = {
  type: 'screens.identify';
};

export type ScreensIdentifyResult = { ok: boolean; message: string };

export type RunningActionMessage = {
  type: 'running.action';
  payload: { action: RunningAppAction; id: string; screenId?: string };
};

export type ListSystemActionsMessage = {
  type: 'list_system_actions';
};

export type SystemActionMessage = {
  type: 'system_action';
  payload: { action: SystemAction };
};

export type VolumeGetMessage = {
  type: 'volume.get';
};

/** `level` is an integer from 0 to 100. */
export type VolumeSetMessage = {
  type: 'volume.set';
  payload: { level: number };
};

export type MediaPlayState = 'playing' | 'paused' | 'stopped' | 'unknown';

export type MediaPlayer = {
  id: string;
  app: string;
  title: string;
  artist: string;
  /** Album title, or '' (an older PC does not send it). */
  album?: string;
  state: MediaPlayState;
  /** Seconds into the track, or null when unknown. */
  positionSec: number | null;
  /** Track length in seconds, or null when unknown. */
  durationSec: number | null;
  /** https URL or small data: image, or '' when there is no cover. */
  artwork: string;
  /**
   * Set on a pushed list: a short id of the cover. An empty `artwork` with an id means the PC
   * already sent that cover and the phone keeps showing the one it holds.
   */
  artworkId?: string;
};

export type MediaCommand = 'play_pause' | 'play' | 'pause' | 'next' | 'previous';

export type MediaListMessage = {
  type: 'media.list';
};

/** Ask the PC to push music changes. Only sent when the PC said it can (`push` on its list). */
export type MediaSubscribeMessage = { type: 'media.subscribe' };
export type MediaUnsubscribeMessage = { type: 'media.unsubscribe' };

export type MediaControlMessage = {
  type: 'media.control';
  payload: { playerId: string; command: MediaCommand };
};

export type MediaSeekMessage = {
  type: 'media.seek';
  payload: { playerId: string; positionSec: number };
};

export type ObsStateMessage = {
  type: 'obs.state';
  /** `retry` skips the PC's reconnect wait, for a person tapping Try again. */
  payload?: { retry: true };
};

/** `target` is a scene name for scene.set and an input name for mic.toggle. */
export type ObsActionMessage = {
  type: 'obs.action';
  payload: { action: ObsAction; target?: string };
};

/** Sets one OBS input's level. The PC answers with no message; the next obs.state shows it. */
export type ObsVolumeMessage = {
  type: 'obs.volume';
  payload: { input: string; db: number };
};

export type PingMessage = {
  type: 'ping';
};

export type ListAppsMessage = {
  type: 'list_apps';
  payload?: {
    includeIcons?: boolean;
    refresh?: boolean;
  };
};

export type PairingRequestMessage = {
  type: 'pairing.request';
  payload: {
    protocolVersion: number;
    sessionId: string;
    challenge: string;
    deviceName: string;
    devicePlatform: 'android' | 'ios' | 'unknown';
    deviceFingerprint: string;
  };
};

export type AuthResponseMessage = {
  type: 'auth.response';
  payload: {
    deviceId: string;
    nonce: string;
    proof: string;
  };
};

export type ClientMessage =
  | LaunchMessage
  | PingMessage
  | ListAppsMessage
  | ListRunningMessage
  | RunningListMessage
  | ScreensIdentifyMessage
  | RunningActionMessage
  | ListSystemActionsMessage
  | SystemActionMessage
  | VolumeGetMessage
  | VolumeSetMessage
  | MediaListMessage
  | MediaControlMessage
  | MediaSeekMessage
  | MediaSubscribeMessage
  | MediaUnsubscribeMessage
  | ObsStateMessage
  | ObsActionMessage
  | ObsVolumeMessage
  | PairingRequestMessage
  | AuthResponseMessage;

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
  | { type: 'apps'; payload: { apps: AppEntry[]; iconsTotal?: number } }
  | { type: 'apps_changed'; payload?: { total?: number } }
  | {
      type: 'running';
      payload: { ids: string[]; manage?: { close: boolean; screens?: true; move?: boolean } };
    }
  | {
      type: 'running.apps';
      payload: { apps: RunningApp[]; close: boolean; move?: boolean; screens?: Screen[] };
    }
  | { type: 'screens.identify.result'; payload: ScreensIdentifyResult }
  | { type: 'running.result'; payload: RunningResult }
  | { type: 'place.result'; payload: PlaceResult }
  | { type: 'system_actions'; payload: { actions: SystemAction[] } }
  | { type: 'volume.level'; payload: { level: number | null; muted: boolean | null } }
  | { type: 'media.players'; payload: { players: MediaPlayer[]; push?: boolean } }
  | { type: 'obs.result'; payload: { action: ObsAction; ok: true } }
  | { type: 'obs.state'; payload: ObsState }
  | { type: 'app_icons'; payload: { icons: { id: string; dataUri: string }[] } }
  | { type: 'app_icons_done'; payload?: { total?: number } };
