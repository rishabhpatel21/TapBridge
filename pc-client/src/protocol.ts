import { ClientMessage } from './types';
import { isSystemAction } from './systemActions';
import { isValidVolumeLevel } from './volumeControl';
import {
  MAX_OBS_TARGET_LENGTH,
  isObsAction,
  isValidVolumeDb,
  obsActionNeedsTarget
} from './obsActions';
import { isRunningAppAction, isValidRunningAppId } from './appWindows';
import { isValidScreenId, parsePlaceRequest } from './placementTypes';
import { isMediaCommand, isValidPlayerId, isValidSeekPosition } from './mediaSessions';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown, maxLength: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;

/** A phone-made id that ties a launch to its answer: short, plain characters only. */
export const MAX_REQUEST_ID_LENGTH = 64;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9_.:-]+$/;
export const isRequestId = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_REQUEST_ID_LENGTH &&
  REQUEST_ID_PATTERN.test(value);

const isOptionalString = (value: unknown, maxLength: number): value is string | undefined =>
  value === undefined || (typeof value === 'string' && value.length <= maxLength);

export const parseClientMessage = (
  value: Record<string, unknown>
): { ok: true; message: ClientMessage } | { ok: false; error: string } => {
  const type = value.type;

  if (type === 'ping') {
    return { ok: true, message: { type: 'ping' } };
  }

  if (type === 'pairing.request') {
    if (!isObject(value.payload)) {
      return { ok: false, error: 'Invalid pairing.request payload' };
    }
    const p = value.payload;
    if (
      typeof p.protocolVersion !== 'number' ||
      !Number.isInteger(p.protocolVersion) ||
      !isNonEmptyString(p.sessionId, 128) ||
      !isNonEmptyString(p.challenge, 256) ||
      !isNonEmptyString(p.deviceName, 120) ||
      !isNonEmptyString(p.deviceFingerprint, 256)
    ) {
      return { ok: false, error: 'Invalid pairing.request fields' };
    }
    const platform =
      p.devicePlatform === 'android' || p.devicePlatform === 'ios' ? p.devicePlatform : 'unknown';
    return {
      ok: true,
      message: {
        type: 'pairing.request',
        payload: {
          protocolVersion: p.protocolVersion,
          sessionId: p.sessionId,
          challenge: p.challenge,
          deviceName: p.deviceName,
          devicePlatform: platform,
          deviceFingerprint: p.deviceFingerprint
        }
      }
    };
  }

  if (type === 'pairing.code_start') {
    return { ok: true, message: { type: 'pairing.code_start' } };
  }

  if (type === 'pairing.code_request') {
    if (!isObject(value.payload)) {
      return { ok: false, error: 'Invalid pairing.code_request payload' };
    }
    const p = value.payload;
    if (
      typeof p.protocolVersion !== 'number' ||
      !Number.isInteger(p.protocolVersion) ||
      !isNonEmptyString(p.sessionId, 128) ||
      typeof p.proof !== 'string' ||
      !/^[0-9a-f]{64}$/.test(p.proof) ||
      !isNonEmptyString(p.deviceName, 120) ||
      !isNonEmptyString(p.deviceFingerprint, 256)
    ) {
      return { ok: false, error: 'Invalid pairing.code_request fields' };
    }
    const platform =
      p.devicePlatform === 'android' || p.devicePlatform === 'ios' ? p.devicePlatform : 'unknown';
    return {
      ok: true,
      message: {
        type: 'pairing.code_request',
        payload: {
          protocolVersion: p.protocolVersion,
          sessionId: p.sessionId,
          proof: p.proof,
          deviceName: p.deviceName,
          devicePlatform: platform,
          deviceFingerprint: p.deviceFingerprint
        }
      }
    };
  }

  if (type === 'auth.response') {
    if (!isObject(value.payload)) {
      return { ok: false, error: 'Invalid auth.response payload' };
    }
    const p = value.payload;
    if (
      !isNonEmptyString(p.deviceId, 128) ||
      !isNonEmptyString(p.nonce, 256) ||
      !isNonEmptyString(p.proof, 256)
    ) {
      return { ok: false, error: 'Invalid auth.response fields' };
    }
    return {
      ok: true,
      message: {
        type: 'auth.response',
        payload: {
          deviceId: p.deviceId,
          nonce: p.nonce,
          proof: p.proof
        }
      }
    };
  }

  if (type === 'list_apps') {
    if (value.payload === undefined) {
      return { ok: true, message: { type: 'list_apps' } };
    }
    if (!isObject(value.payload)) {
      return { ok: false, error: 'Invalid list_apps payload' };
    }
    const includeIcons = value.payload.includeIcons;
    if (includeIcons !== undefined && typeof includeIcons !== 'boolean') {
      return { ok: false, error: 'Invalid list_apps payload' };
    }
    const refresh = value.payload.refresh;
    if (refresh !== undefined && typeof refresh !== 'boolean') {
      return { ok: false, error: 'Invalid list_apps payload' };
    }
    return { ok: true, message: { type: 'list_apps', payload: { includeIcons, refresh } } };
  }

  if (type === 'list_running') {
    return { ok: true, message: { type: 'list_running' } };
  }

  if (type === 'running.list') {
    return { ok: true, message: { type: 'running.list' } };
  }

  if (type === 'screens.identify') {
    return { ok: true, message: { type: 'screens.identify' } };
  }

  if (type === 'running.action') {
    if (
      !isObject(value.payload) ||
      !isRunningAppAction(value.payload.action) ||
      !isValidRunningAppId(value.payload.id)
    ) {
      return { ok: false, error: 'Invalid running app action' };
    }
    const { action, id } = value.payload;
    const hasScreen = Object.prototype.hasOwnProperty.call(value.payload, 'screenId');
    if (action === 'move') {
      // Exactly { action, id, screenId }: a move needs a valid screen and nothing else.
      if (Object.keys(value.payload).length !== 3 || !isValidScreenId(value.payload.screenId)) {
        return { ok: false, error: 'Invalid running app action' };
      }
      return {
        ok: true,
        message: {
          type: 'running.action',
          payload: { action, id, screenId: value.payload.screenId }
        }
      };
    }
    if (hasScreen) return { ok: false, error: 'Invalid running app action' };
    return { ok: true, message: { type: 'running.action', payload: { action, id } } };
  }

  if (type === 'list_system_actions') {
    return { ok: true, message: { type: 'list_system_actions' } };
  }

  if (type === 'system_action') {
    if (!isObject(value.payload) || !isSystemAction(value.payload.action)) {
      return { ok: false, error: 'Invalid system action' };
    }
    return {
      ok: true,
      message: { type: 'system_action', payload: { action: value.payload.action } }
    };
  }

  if (type === 'volume.get') {
    return { ok: true, message: { type: 'volume.get' } };
  }

  if (type === 'volume.set') {
    if (!isObject(value.payload) || !isValidVolumeLevel(value.payload.level)) {
      return { ok: false, error: 'Invalid volume level' };
    }
    return { ok: true, message: { type: 'volume.set', payload: { level: value.payload.level } } };
  }

  if (type === 'media.list') {
    return { ok: true, message: { type: 'media.list' } };
  }

  if (type === 'media.subscribe') {
    return { ok: true, message: { type: 'media.subscribe' } };
  }

  if (type === 'media.unsubscribe') {
    return { ok: true, message: { type: 'media.unsubscribe' } };
  }

  if (type === 'media.control') {
    if (
      !isObject(value.payload) ||
      !isValidPlayerId(value.payload.playerId) ||
      !isMediaCommand(value.payload.command)
    ) {
      return { ok: false, error: 'Invalid media command' };
    }
    return {
      ok: true,
      message: {
        type: 'media.control',
        payload: { playerId: value.payload.playerId, command: value.payload.command }
      }
    };
  }

  if (type === 'media.seek') {
    if (
      !isObject(value.payload) ||
      !isValidPlayerId(value.payload.playerId) ||
      !isValidSeekPosition(value.payload.positionSec)
    ) {
      return { ok: false, error: 'Invalid media seek' };
    }
    return {
      ok: true,
      message: {
        type: 'media.seek',
        payload: { playerId: value.payload.playerId, positionSec: value.payload.positionSec }
      }
    };
  }

  if (type === 'obs.state') {
    if (value.payload === undefined) return { ok: true, message: { type: 'obs.state' } };
    if (!isObject(value.payload) || typeof value.payload.retry !== 'boolean') {
      return { ok: false, error: 'Invalid OBS state request' };
    }
    return value.payload.retry
      ? { ok: true, message: { type: 'obs.state', payload: { retry: true } } }
      : { ok: true, message: { type: 'obs.state' } };
  }

  if (type === 'obs.action') {
    if (!isObject(value.payload) || !isObsAction(value.payload.action)) {
      return { ok: false, error: 'Invalid OBS action' };
    }
    const { action, target } = value.payload;
    if (!obsActionNeedsTarget(action)) {
      return { ok: true, message: { type: 'obs.action', payload: { action } } };
    }
    if (!isNonEmptyString(target, MAX_OBS_TARGET_LENGTH)) {
      return { ok: false, error: 'Invalid OBS target' };
    }
    return { ok: true, message: { type: 'obs.action', payload: { action, target } } };
  }

  if (type === 'obs.volume') {
    if (!isObject(value.payload)) return { ok: false, error: 'Invalid OBS volume' };
    const { input, db } = value.payload;
    if (!isNonEmptyString(input, MAX_OBS_TARGET_LENGTH) || !isValidVolumeDb(db)) {
      return { ok: false, error: 'Invalid OBS volume' };
    }
    return { ok: true, message: { type: 'obs.volume', payload: { input, db } } };
  }

  if (type === 'launch') {
    if (!isObject(value.payload)) {
      return { ok: false, error: 'Invalid launch payload' };
    }
    const payload = value.payload;
    const kind = payload.kind;
    if (typeof kind !== 'string' || (kind !== 'app' && kind !== 'website')) {
      return { ok: false, error: 'Invalid launch kind' };
    }
    if (kind === 'website') {
      if (!isNonEmptyString(payload.target, 2048)) {
        return { ok: false, error: 'Invalid launch target' };
      }
    } else if (!isOptionalString(payload.target, 2048)) {
      return { ok: false, error: 'Invalid launch target' };
    }
    if (!isOptionalString(payload.id, 120) || !isOptionalString(payload.name, 200)) {
      return { ok: false, error: 'Invalid launch metadata' };
    }
    if (payload.requestId !== undefined && !isRequestId(payload.requestId)) {
      return { ok: false, error: 'Invalid launch request id' };
    }
    const place = payload.place === undefined ? undefined : parsePlaceRequest(payload.place);
    if (place === null) {
      return { ok: false, error: 'Invalid launch place' };
    }
    return {
      ok: true,
      message: {
        type: 'launch',
        payload: {
          id: payload.id as string | undefined,
          name: payload.name as string | undefined,
          kind,
          target: payload.target as string | undefined,
          ...(payload.requestId !== undefined ? { requestId: payload.requestId as string } : {}),
          ...(place ? { place } : {})
        }
      }
    };
  }

  return { ok: false, error: 'Unsupported message type' };
};
