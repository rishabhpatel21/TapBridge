import fs from 'fs';
import path from 'path';
import { ObsSettings, isValidObsPort } from './obsActions';
import type { SystemActionGroup, SystemActionsConfig } from './systemActions';

export const OWNER_SETTINGS_FILE_NAME = 'settings.json';
const MAX_SETTINGS_FILE_BYTES = 16 * 1024;
const ACTION_GROUPS: readonly SystemActionGroup[] = ['media', 'volume', 'power', 'apps', 'windows'];

/** Choices the PC owner makes in the desktop app. They win over config.json. */
export type OwnerSettings = {
  systemActions?: SystemActionsConfig;
  /** The OBS password is not here: it lives in the encrypted vault. */
  obs?: ObsSettings;
};

const parseSystemActions = (value: unknown): SystemActionsConfig | undefined => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const source = value as Record<string, unknown>;
  const result: SystemActionsConfig = {};
  for (const group of ACTION_GROUPS) {
    if (typeof source[group] === 'boolean') result[group] = source[group];
  }
  return result;
};

const parseObsSettings = (value: unknown): ObsSettings | undefined => {
  if (typeof value !== 'object' || value === null) return undefined;
  const { enabled, port } = value as Record<string, unknown>;
  return typeof enabled === 'boolean' && isValidObsPort(port) ? { enabled, port } : undefined;
};

/** Parses stored JSON, ignoring anything unexpected. Never throws. */
export const parseOwnerSettings = (raw: string): OwnerSettings => {
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return {};
    const source = data as Record<string, unknown>;
    const obs = parseObsSettings(source.obs);
    return { systemActions: parseSystemActions(source.systemActions), ...(obs ? { obs } : {}) };
  } catch {
    return {};
  }
};

export const loadOwnerSettings = (filePath: string): OwnerSettings => {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > MAX_SETTINGS_FILE_BYTES) return {};
    return parseOwnerSettings(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return {};
  }
};

export const saveOwnerSettings = (filePath: string, settings: OwnerSettings): void => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(settings), { mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
};

/** Owner choices override config.json one group at a time. */
export const mergeSystemActions = (
  fromConfig: SystemActionsConfig | undefined,
  fromOwner: SystemActionsConfig | undefined
): SystemActionsConfig => ({ ...fromConfig, ...fromOwner });

/** Reads a settings.update payload, returning only valid booleans, or an error. */
export const parseSystemActionsUpdate = (
  value: unknown
): { ok: true; update: SystemActionsConfig } | { ok: false; error: string } => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'systemActions must be an object' };
  }
  const update: SystemActionsConfig = {};
  for (const [key, setting] of Object.entries(value)) {
    if (!(ACTION_GROUPS as readonly string[]).includes(key)) {
      return { ok: false, error: `Unknown systemActions option "${key}"` };
    }
    if (typeof setting !== 'boolean') {
      return { ok: false, error: `systemActions.${key} must be true or false` };
    }
    update[key as SystemActionGroup] = setting;
  }
  return { ok: true, update };
};

const GROUP_LABELS: Record<SystemActionGroup, string> = {
  media: 'Media controls',
  volume: 'Volume controls',
  power: 'Lock and sleep',
  apps: 'Close apps',
  windows: 'Move windows'
};

/** One short activity line for a settings change, such as "Lock and sleep turned on". */
export const describeSystemActionsChange = (update: SystemActionsConfig): string =>
  ACTION_GROUPS.filter((group) => update[group] !== undefined)
    .map((group) => `${GROUP_LABELS[group]} turned ${update[group] ? 'on' : 'off'}`)
    .join(', ') || 'Phone actions unchanged';
