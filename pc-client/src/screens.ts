import crypto from 'crypto';
import type { Screen } from './types';

/**
 * Turns the monitors the Windows script reports into the screens the phone may see. The raw
 * rows carry a display adapter name and a monitor DeviceID. Both identify hardware, so they are
 * only ever hashed here: neither leaves this module, goes to a phone, or gets written to a log.
 */

/** One monitor as the script reports it. Never leaves this module. */
export type MonitorRow = {
  adapter: string;
  deviceId: string;
  main: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ScreenList = {
  screens: Screen[];
  /** Raw monitor index to screen id, for windows. Monitors that were dropped are absent. */
  idByMonitor: ReadonlyMap<number, string>;
};

export const MAX_SCREENS = 8;
const MAX_COORDINATE = 1_000_000;
const MAX_SIZE = 100_000;
const SCREEN_ID_PREFIX = 'scr:';
const SCREEN_ID_HEX_LENGTH = 16;

export const EMPTY_SCREEN_LIST: ScreenList = { screens: [], idByMonitor: new Map() };

const isWholeNumber = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= limit;

const isMonitorRow = (value: unknown): value is MonitorRow => {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.adapter === 'string' &&
    typeof row.deviceId === 'string' &&
    typeof row.main === 'boolean' &&
    isWholeNumber(row.x, MAX_COORDINATE) &&
    isWholeNumber(row.y, MAX_COORDINATE) &&
    isWholeNumber(row.width, MAX_SIZE) &&
    isWholeNumber(row.height, MAX_SIZE) &&
    row.width > 0 &&
    row.height > 0
  );
};

const hashHex = (text: string): string =>
  crypto.createHash('sha256').update(text).digest('hex').slice(0, SCREEN_ID_HEX_LENGTH);

const baseKey = (row: MonitorRow): string => (row.deviceId || row.adapter).toLowerCase();

const fullKey = (row: MonitorRow): string => `${row.deviceId}|${row.adapter}`.toLowerCase();

/** A stable id per monitor. Two monitors that would collide are told apart by more detail. */
const assignIds = (rows: MonitorRow[]): string[] => {
  const base = rows.map(baseKey);
  const detailed = rows.map((row, index) =>
    base.filter((key) => key === base[index]).length > 1 ? fullKey(row) : base[index]
  );
  const keys = detailed.map((key, index) =>
    detailed.filter((other) => other === key).length > 1 ? `${key}|${index}` : key
  );
  return keys.map((key) => `${SCREEN_ID_PREFIX}${hashHex(key)}`);
};

/** Number 1 is the main screen. The others follow from left to right, then top to bottom. */
const orderMonitors = (indexes: number[], rows: MonitorRow[]): number[] => {
  const flagged = indexes.filter((i) => rows[i].main);
  const atOrigin = indexes.filter((i) => rows[i].x === 0 && rows[i].y === 0);
  const main = flagged[0] ?? atOrigin[0] ?? indexes[0];
  const rest = indexes
    .filter((i) => i !== main)
    .sort((a, b) => rows[a].x - rows[b].x || rows[a].y - rows[b].y || a - b);
  return [main, ...rest];
};

/** Builds the screens from raw script output. Anything malformed is dropped, never thrown. */
export const buildScreens = (raw: unknown): ScreenList => {
  if (!Array.isArray(raw)) return EMPTY_SCREEN_LIST;
  const valid: { index: number; row: MonitorRow }[] = [];
  raw.forEach((row, index) => {
    if (isMonitorRow(row)) valid.push({ index, row });
  });
  if (valid.length === 0) return EMPTY_SCREEN_LIST;
  const rows = valid.map((entry) => entry.row);
  const ids = assignIds(rows);
  const order = orderMonitors(
    rows.map((_, i) => i),
    rows
  ).slice(0, MAX_SCREENS);
  const idByMonitor = new Map<number, string>();
  const screens = order.map((position, n): Screen => {
    const { row } = valid[position];
    idByMonitor.set(valid[position].index, ids[position]);
    return {
      id: ids[position],
      number: n + 1,
      main: n === 0,
      x: row.x,
      y: row.y,
      width: row.width,
      height: row.height
    };
  });
  return { screens, idByMonitor };
};

/** The screens of the windows, topmost window first, without repeats. */
export const screenIdsOf = (
  monitorIndexes: readonly number[],
  idByMonitor: ReadonlyMap<number, string>
): string[] => {
  const ids: string[] = [];
  for (const index of monitorIndexes) {
    const id = idByMonitor.get(index);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
};

export const IDENTIFY_COOLDOWN_MS = 3_000;
export const IDENTIFY_OK_MESSAGE = 'Look at your screens.';
export const IDENTIFY_BUSY_MESSAGE = 'Please wait a moment and try again.';
export const IDENTIFY_NEEDS_DESKTOP_MESSAGE =
  'Open the TapBridge app on your PC to identify screens.';
export const IDENTIFY_FAILED_MESSAGE = "Couldn't read your PC's screens.";
