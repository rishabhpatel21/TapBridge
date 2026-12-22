import fs from 'fs';
import path from 'path';
import { ActivityEntry } from './types';

export const ACTIVITY_FILE_NAME = 'activity.json';
export const MAX_ACTIVITY_ENTRIES = 50;
const MAX_ACTIVITY_FILE_BYTES = 256 * 1024;
const MAX_MESSAGE_LENGTH = 300;
const SAVE_DEBOUNCE_MS = 500;
const ACTIVITY_KINDS: ReadonlySet<string> = new Set([
  'pairing',
  'auth',
  'launch',
  'device',
  'security'
]);

const optionalString = (value: unknown, maxLength: number): string | undefined =>
  typeof value === 'string' && value.length <= maxLength ? value : undefined;

const parseEntry = (value: unknown): ActivityEntry | null => {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== 'string' || v.id.length === 0 || v.id.length > 64) return null;
  if (typeof v.ts !== 'number' || !Number.isFinite(v.ts) || v.ts <= 0) return null;
  if (typeof v.kind !== 'string' || !ACTIVITY_KINDS.has(v.kind)) return null;
  if (typeof v.message !== 'string' || v.message.length > MAX_MESSAGE_LENGTH) return null;
  const outcome = v.outcome === 'ok' || v.outcome === 'failed' ? v.outcome : undefined;
  return {
    id: v.id,
    ts: v.ts,
    kind: v.kind as ActivityEntry['kind'],
    message: v.message,
    deviceId: optionalString(v.deviceId, 128),
    deviceName: optionalString(v.deviceName, 128),
    outcome
  };
};

/** Parses stored JSON, dropping malformed entries. Never throws. */
export const parseActivityFile = (raw: string): ActivityEntry[] => {
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data
      .map(parseEntry)
      .filter((entry): entry is ActivityEntry => entry !== null)
      .slice(0, MAX_ACTIVITY_ENTRIES);
  } catch {
    return [];
  }
};

export const loadActivity = (filePath: string): ActivityEntry[] => {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > MAX_ACTIVITY_FILE_BYTES) return [];
    return parseActivityFile(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return [];
  }
};

export const saveActivity = (filePath: string, entries: ActivityEntry[]): void => {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(entries.slice(0, MAX_ACTIVITY_ENTRIES)), {
    mode: 0o600
  });
  fs.renameSync(tmpPath, filePath);
};

/** Newest-first activity list that survives restarts. Writes are debounced. */
export class ActivityStore {
  private entries: ActivityEntry[];
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly filePath: string,
    private readonly onSaveError: (error: unknown) => void = () => undefined
  ) {
    this.entries = loadActivity(filePath);
  }

  list(): ActivityEntry[] {
    return [...this.entries];
  }

  add(entry: ActivityEntry): void {
    this.entries.unshift(entry);
    if (this.entries.length > MAX_ACTIVITY_ENTRIES) {
      this.entries.length = MAX_ACTIVITY_ENTRIES;
    }
    this.scheduleSave();
  }

  /** Writes any pending change immediately. Call on shutdown. */
  flush(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.save();
  }

  private scheduleSave(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.save();
    }, SAVE_DEBOUNCE_MS);
    this.timer.unref();
  }

  private save(): void {
    try {
      saveActivity(this.filePath, this.entries);
    } catch (error) {
      this.onSaveError(error);
    }
  }
}
