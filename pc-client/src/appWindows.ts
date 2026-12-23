import crypto from 'crypto';
import path from 'path';
import type { DiscoveredApp } from './types';
import { candidateNames, normalizeProcessName } from './runningApps';
import { runPowerShell, type ScriptRequest } from './windowsScript';
import { buildScreens, screenIdsOf, type ScreenList } from './screens';
import type { Screen } from './types';
import type { MoveOpenResult } from './placementTypes';

export {
  WINDOWS_SCRIPT,
  BOOTSTRAP_SCRIPT,
  buildPowerShellCommand,
  SCRIPT_TIMEOUT_MS
} from './windowsScript';
export type { ScriptRequest, PowerShellCommand } from './windowsScript';

/**
 * Lets a paired phone see which apps have windows open on a Windows PC, bring one to the front,
 * close it, or force close it. The phone only ever sends an app id and one of three fixed
 * actions. The id is looked up in a fresh list on the PC, and the program path that belongs to
 * it goes to PowerShell through an environment variable, never as script text. Window titles
 * (they can hold document names), paths and process ids stay inside this file: none of them is
 * sent to the phone or written to a log.
 */
export const RUNNING_APP_ACTIONS = ['focus', 'close', 'force_close', 'move'] as const;
export type RunningAppAction = (typeof RUNNING_APP_ACTIONS)[number];

export type RunningAppState = 'front' | 'open' | 'minimised';

export type RunningApp = {
  /** Always opaque: a hash of the program's path, so one id always means one program. */
  id: string;
  /** The id of the discovered app this program matches. Only for the icon, never for actions. */
  appId?: string;
  name: string;
  state: RunningAppState;
  windows: number;
  /** The screens its windows are on, the topmost window's screen first. Absent if unknown. */
  screenIds?: string[];
};

export type RunningAppResultCode =
  | 'closing_off'
  | 'not_running'
  | 'still_open'
  | 'blocked'
  | 'cooldown'
  | 'failed'
  | 'moving_off'
  | 'fullscreen'
  | 'screen_missing';

export type RunningAppResult = {
  ok: boolean;
  code?: RunningAppResultCode;
  message: string;
};

/** One top-level window as the script reports it. Never leaves this module. */
export type WindowRow = {
  exe: string;
  pid: number;
  /** The program's file description, such as "Microsoft Word", or ''. */
  desc: string;
  iconic: boolean;
  front: boolean;
  /** Index into the monitor list of the same run, or -1 when unknown. */
  monitor: number;
};

/** What one list run returns: the apps and the screens they are on. */
export type RunningSnapshot = { apps: RunningApp[]; screens: Screen[] };

export const MAX_RUNNING_APPS = 50;
export const MAX_RUNNING_APP_ID_LENGTH = 128;
export const MAX_PENDING_ACTIONS = 3;
export const MAX_KNOWN_IDS = 200;
export const CLOSE_COOLDOWN_MS = 1_000;
export const LIST_REUSE_MS = 1_000;
const MAX_NAME_LENGTH = 60;
const OPAQUE_ID_HEX_LENGTH = 16;

export const MESSAGE_STILL_OPEN = 'Still open. Check your PC.';
export const MESSAGE_FOCUS_BLOCKED =
  "Windows kept it in the background. Click it on your PC's taskbar.";
export const MESSAGE_ACCESS_DENIED = "Windows doesn't let TapBridge control this app.";
const MESSAGE_MOVED = 'Moved.';
const MESSAGE_MOVING_OFF = 'Moving windows is off on your PC.';
const MESSAGE_FULLSCREEN = 'Full-screen apps are left where they are.';
const MESSAGE_SCREEN_MISSING = "That screen isn't connected any more.";
const MESSAGE_MOVE_BLOCKED = "Windows doesn't let TapBridge move this app.";
const MESSAGE_MOVE_FAILED = "TapBridge couldn't move it.";
const MESSAGE_CLOSING_OFF = 'Closing apps is off on your PC.';
const MESSAGE_NOT_RUNNING = 'That app is no longer open.';
const MESSAGE_COOLDOWN = 'Please wait a moment before closing another app.';
const MESSAGE_BUSY = 'Please wait a moment and try again.';
const MESSAGE_FAILED = "TapBridge couldn't do that.";
const MESSAGE_LIST_FAILED = "Couldn't read the apps open on your PC.";
const MESSAGE_UNAVAILABLE = 'This is only available on Windows PCs.';

export const isRunningAppAction = (value: unknown): value is RunningAppAction =>
  typeof value === 'string' && (RUNNING_APP_ACTIONS as readonly string[]).includes(value);

export const isValidRunningAppId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_RUNNING_APP_ID_LENGTH;

/** Programs the phone can never see or act on, compared by file name without ".exe". */
const EXCLUDED_PROCESSES: ReadonlySet<string> = new Set(
  [
    'explorer',
    'applicationframehost',
    'shellexperiencehost',
    'startmenuexperiencehost',
    'searchhost',
    'searchapp',
    'textinputhost',
    'lockapp',
    'logonui',
    'consent',
    'pickerhost',
    'credentialuibroker',
    'securityhealthhost',
    'sihost',
    'ctfmon',
    'dwm',
    'fontdrvhost',
    'csrss',
    'wininit',
    'winlogon',
    'services',
    'lsass',
    'smss',
    'svchost',
    'taskmgr'
  ].map((name) => name.toLowerCase())
);

// ------------------------------------------------------------------------------- the module

export type AppWindowsEvent = {
  action: 'close' | 'force_close' | 'move';
  app: string;
  ok: boolean;
};

export type AppWindowsDeps = {
  runScript?: (request: ScriptRequest) => Promise<string>;
  now?: () => number;
  discoveredApps?: () => Promise<Pick<DiscoveredApp, 'id' | 'name' | 'target'>[]>;
  /** The server's own program and its parent, which are never listed or acted on. */
  self?: { execPath: string; pid: number; parentPid: number };
  isClosingEnabled?: () => boolean;
  platform?: NodeJS.Platform;
  /** Moves the front-most window of a program to a screen. Absent when moving is not built in. */
  moveWindow?: (
    exePath: string,
    screenId: string,
    isAllowed: () => boolean
  ) => Promise<MoveOpenResult>;
  /** Called after each close and force close, with the app name and outcome only. */
  onEvent?: (event: AppWindowsEvent) => void;
};

export type AppWindows = {
  list(): Promise<RunningApp[]>;
  /** The apps and the screens from one PowerShell run. fresh skips the one second reuse. */
  snapshot(fresh?: boolean): Promise<RunningSnapshot>;
  run(
    action: RunningAppAction,
    id: string,
    isAllowed: () => boolean,
    onEvent?: (event: AppWindowsEvent) => void,
    screenId?: string
  ): Promise<RunningAppResult>;
};

type Entry = { app: RunningApp; exePath: string };
type Listing = { entries: Entry[]; screens: ScreenList };
type KnownApp = { exePath: string; name: string };

const baseName = (exePath: string): string => path.win32.basename(exePath);

export const isExcludedName = (exePath: string): boolean =>
  EXCLUDED_PROCESSES.has(normalizeProcessName(baseName(exePath)));

export const opaqueAppId = (exePath: string): string =>
  `run:${crypto
    .createHash('sha256')
    .update(exePath.toLowerCase())
    .digest('hex')
    .slice(0, OPAQUE_ID_HEX_LENGTH)}`;

const clipName = (value: string): string =>
  value.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);

const friendlyFileName = (exePath: string): string => {
  const stem = baseName(exePath)
    .replace(/\.exe$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!stem) return 'App';
  const plain = stem === stem.toLowerCase() || stem === stem.toUpperCase();
  const text = plain ? stem.toLowerCase() : stem;
  return clipName(text.charAt(0).toUpperCase() + text.slice(1));
};

const isRow = (value: unknown): value is WindowRow => {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.exe === 'string' &&
    row.exe.length > 0 &&
    typeof row.pid === 'number' &&
    typeof row.iconic === 'boolean' &&
    typeof row.front === 'boolean'
  );
};

type ScriptList = { rows: WindowRow[]; screens: ScreenList };

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The list run prints { windows, screens }. Bad screens never cost the app list. */
const parseList = (output: string): ScriptList => {
  const parsed: unknown = JSON.parse(output.trim() || '{}');
  if (typeof parsed !== 'object' || parsed === null) throw new Error('Unexpected script output');
  const body = parsed as { windows?: unknown; screens?: unknown };
  const rows = asArray(body.windows)
    .filter(isRow)
    .map((row) => ({
      exe: row.exe,
      pid: row.pid,
      desc: typeof row.desc === 'string' ? row.desc : '',
      iconic: row.iconic,
      front: row.front,
      monitor: Number.isInteger(row.monitor) ? row.monitor : -1
    }));
  return { rows, screens: buildScreens(body.screens) };
};

const parseStatus = (output: string): string => {
  const parsed: unknown = JSON.parse(output.trim());
  const status = (parsed as { status?: unknown } | null)?.status;
  if (typeof status !== 'string') throw new Error('Unexpected script output');
  return status;
};

export const createAppWindows = (deps: AppWindowsDeps = {}): AppWindows => {
  const runScript = deps.runScript ?? runPowerShell;
  const now = deps.now ?? Date.now;
  const discoveredApps = deps.discoveredApps ?? (async () => []);
  const self = deps.self ?? {
    execPath: process.execPath,
    pid: process.pid,
    parentPid: process.ppid
  };
  const isClosingEnabled = deps.isClosingEnabled ?? (() => false);
  const platform = deps.platform ?? process.platform;

  const readList = async (): Promise<ScriptList> => parseList(await runScript({ mode: 'list' }));

  const build = async (rows: WindowRow[], screens: ScreenList): Promise<Entry[]> => {
    const selfPaths = new Set<string>([self.execPath.toLowerCase()]);
    for (const row of rows) {
      if (row.pid === self.pid || row.pid === self.parentPid) selfPaths.add(row.exe.toLowerCase());
    }
    const groups = new Map<string, { exe: string; desc: string; rows: WindowRow[] }>();
    for (const row of rows) {
      if (isExcludedName(row.exe) || selfPaths.has(row.exe.toLowerCase())) continue;
      const key = row.exe.toLowerCase();
      const group = groups.get(key) ?? { exe: row.exe, desc: row.desc, rows: [] };
      group.rows.push(row);
      groups.set(key, group);
    }
    let discovered: Pick<DiscoveredApp, 'id' | 'name' | 'target'>[] = [];
    try {
      discovered = await discoveredApps();
    } catch {
      discovered = [];
    }
    const usedAppIds = new Set<string>();
    const entries: Entry[] = [];
    for (const group of groups.values()) {
      const exeName = normalizeProcessName(baseName(group.exe));
      const match = discovered.find(
        (app) =>
          !usedAppIds.has(app.id) &&
          candidateNames({ id: app.id, name: app.name, target: app.target }).includes(exeName)
      );
      if (match) usedAppIds.add(match.id);
      const name = match ? match.name : clipName(group.desc) || friendlyFileName(group.exe);
      const allMinimised = group.rows.every((row) => row.iconic);
      const screenIds = screenIdsOf(
        group.rows.map((row) => row.monitor),
        screens.idByMonitor
      );
      entries.push({
        exePath: group.exe,
        app: {
          id: opaqueAppId(group.exe),
          ...(match ? { appId: match.id } : {}),
          name,
          state: group.rows.some((row) => row.front)
            ? 'front'
            : allMinimised
              ? 'minimised'
              : 'open',
          windows: group.rows.length,
          ...(screenIds.length > 0 ? { screenIds } : {})
        }
      });
    }
    // Only one app can be in front: keep the first and treat the rest as open.
    let frontSeen = false;
    for (const entry of entries) {
      if (entry.app.state !== 'front') continue;
      if (frontSeen) entry.app.state = 'open';
      frontSeen = true;
    }
    entries.sort((a, b) => {
      const aFront = a.app.state === 'front' ? 0 : 1;
      const bFront = b.app.state === 'front' ? 0 : 1;
      if (aFront !== bFront) return aFront - bFront;
      return (
        a.app.name.localeCompare(b.app.name, undefined, { sensitivity: 'base' }) ||
        a.app.id.localeCompare(b.app.id)
      );
    });
    return entries.slice(0, MAX_RUNNING_APPS);
  };

  // Which program an id means, from the latest listings. Bounded; the oldest are dropped first.
  const known = new Map<string, KnownApp>();
  const remember = (entries: Entry[]): void => {
    for (const entry of entries) {
      known.delete(entry.app.id);
      known.set(entry.app.id, { exePath: entry.exePath, name: entry.app.name });
    }
    while (known.size > MAX_KNOWN_IDS) {
      const oldest = known.keys().next();
      if (oldest.done) break;
      known.delete(oldest.value);
    }
  };

  const readListing = async (): Promise<Listing> => {
    const { rows, screens } = await readList();
    const entries = await build(rows, screens);
    remember(entries);
    return { entries, screens };
  };

  const readEntries = async (): Promise<Entry[]> => (await readListing()).entries;

  /** The program path must still pass the exclusions, whatever was remembered. */
  const isActable = (exePath: string): boolean =>
    !isExcludedName(exePath) && exePath.toLowerCase() !== self.execPath.toLowerCase();

  // One PowerShell run serves everyone who asks within a second.
  let cached: { at: number; listing: Promise<Listing> } | null = null;
  const sharedListing = (fresh: boolean): Promise<Listing> => {
    if (!fresh && cached && now() - cached.at < LIST_REUSE_MS) return cached.listing;
    const listing = readListing();
    const slot = { at: now(), listing };
    cached = slot;
    listing.catch(() => {
      if (cached === slot) cached = null;
    });
    return listing;
  };

  const readSnapshot = async (fresh: boolean): Promise<RunningSnapshot> => {
    if (platform !== 'win32') throw new Error(MESSAGE_UNAVAILABLE);
    try {
      const { entries, screens } = await sharedListing(fresh);
      return {
        apps: entries.map((entry) => ({
          ...entry.app,
          ...(entry.app.screenIds ? { screenIds: [...entry.app.screenIds] } : {})
        })),
        screens: screens.screens.map((screen) => ({ ...screen }))
      };
    } catch {
      throw new Error(MESSAGE_LIST_FAILED);
    }
  };

  const snapshot = (fresh = false): Promise<RunningSnapshot> => readSnapshot(fresh);
  const list = async (): Promise<RunningApp[]> => (await readSnapshot(false)).apps;

  let queue: Promise<unknown> = Promise.resolve();
  let pending = 0;
  let lastCloseEndedAt: number | null = null;

  const outcome = (code: RunningAppResultCode, message: string): RunningAppResult => ({
    ok: false,
    code,
    message
  });

  const findProgram = async (id: string): Promise<KnownApp | undefined> => {
    const remembered = known.get(id);
    if (remembered) return remembered;
    const entry = (await readEntries()).find((candidate) => candidate.app.id === id);
    return entry ? { exePath: entry.exePath, name: entry.app.name } : undefined;
  };

  const execute = async (
    action: RunningAppAction,
    id: string,
    isAllowed: () => boolean,
    onEvent: ((event: AppWindowsEvent) => void) | undefined,
    screenId: string | undefined
  ): Promise<RunningAppResult> => {
    if (platform !== 'win32') return outcome('failed', MESSAGE_UNAVAILABLE);
    if (action === 'move') return executeMove(id, screenId, isAllowed, onEvent);
    const destructive = action !== 'focus';
    if (destructive && !isClosingEnabled()) return outcome('closing_off', MESSAGE_CLOSING_OFF);
    if (destructive && lastCloseEndedAt !== null && now() - lastCloseEndedAt < CLOSE_COOLDOWN_MS) {
      return outcome('cooldown', MESSAGE_COOLDOWN);
    }
    let program: KnownApp | undefined;
    try {
      program = await findProgram(id);
    } catch {
      return outcome('failed', MESSAGE_FAILED);
    }
    if (!program || !isActable(program.exePath)) return outcome('not_running', MESSAGE_NOT_RUNNING);
    // Last checks before touching anything: the phone may have been revoked, or the owner may
    // have switched closing off, while the list was read.
    if (!isAllowed()) return outcome('failed', MESSAGE_FAILED);
    if (destructive && !isClosingEnabled()) return outcome('closing_off', MESSAGE_CLOSING_OFF);
    cached = null;
    let result: RunningAppResult;
    try {
      const status = parseStatus(await runScript({ mode: action, exePath: program.exePath }));
      if (status === 'not_found') known.delete(id);
      result = interpret(action, status);
    } catch {
      result = outcome('failed', MESSAGE_FAILED);
    }
    // Nothing happened when the app was already gone, so no cooldown and no event.
    if (destructive && result.code !== 'not_running') {
      lastCloseEndedAt = now();
      onEvent?.({ action: action as 'close' | 'force_close', app: program.name, ok: result.ok });
    }
    return result;
  };

  const interpretMove = (result: MoveOpenResult): RunningAppResult => {
    if (result.ok) return { ok: true, message: MESSAGE_MOVED };
    switch (result.code) {
      case 'moving_off':
        return outcome('moving_off', MESSAGE_MOVING_OFF);
      case 'no_window':
        return outcome('not_running', MESSAGE_NOT_RUNNING);
      case 'fullscreen':
        return outcome('fullscreen', MESSAGE_FULLSCREEN);
      case 'screen_missing':
        return outcome('screen_missing', MESSAGE_SCREEN_MISSING);
      case 'blocked':
        return outcome('blocked', MESSAGE_MOVE_BLOCKED);
      default:
        return outcome('failed', MESSAGE_MOVE_FAILED);
    }
  };

  /** Moving needs no closing switch and has no cooldown; the move itself checks its own switch. */
  const executeMove = async (
    id: string,
    screenId: string | undefined,
    isAllowed: () => boolean,
    onEvent: ((event: AppWindowsEvent) => void) | undefined
  ): Promise<RunningAppResult> => {
    if (!deps.moveWindow || !screenId) return outcome('failed', MESSAGE_MOVE_FAILED);
    let program: KnownApp | undefined;
    try {
      program = await findProgram(id);
    } catch {
      return outcome('failed', MESSAGE_MOVE_FAILED);
    }
    if (!program || !isActable(program.exePath)) return outcome('not_running', MESSAGE_NOT_RUNNING);
    if (!isAllowed()) return outcome('failed', MESSAGE_MOVE_FAILED);
    // The list is stale the moment a window moves, so it is dropped before and after.
    cached = null;
    let result: RunningAppResult;
    try {
      result = interpretMove(await deps.moveWindow(program.exePath, screenId, isAllowed));
    } catch {
      result = outcome('failed', MESSAGE_MOVE_FAILED);
    }
    cached = null;
    if (result.code === 'not_running') known.delete(id);
    // Only a move that was tried is logged: not one that was refused before anything happened.
    const tried = result.ok || ['fullscreen', 'blocked', 'failed'].includes(result.code ?? '');
    if (tried) onEvent?.({ action: 'move', app: program.name, ok: result.ok });
    return result;
  };

  const interpret = (action: RunningAppAction, status: string): RunningAppResult => {
    if (status === 'denied') return outcome('blocked', MESSAGE_ACCESS_DENIED);
    if (status === 'not_found') return outcome('not_running', MESSAGE_NOT_RUNNING);
    if (status === 'blocked') return outcome('blocked', MESSAGE_FOCUS_BLOCKED);
    if (status === 'still_open') return outcome('still_open', MESSAGE_STILL_OPEN);
    if (status !== 'ok') return outcome('failed', MESSAGE_FAILED);
    return action === 'focus'
      ? { ok: true, message: 'Brought to the front.' }
      : { ok: true, message: 'Closed.' };
  };

  const run = (
    action: RunningAppAction,
    id: string,
    isAllowed: () => boolean,
    onEvent: ((event: AppWindowsEvent) => void) | undefined = deps.onEvent,
    screenId?: string
  ): Promise<RunningAppResult> => {
    // Each action can take a second, so a phone cannot stack up PowerShell runs.
    if (pending >= MAX_PENDING_ACTIONS) return Promise.resolve(outcome('cooldown', MESSAGE_BUSY));
    pending += 1;
    const next = queue.then(() =>
      execute(action, id, isAllowed, onEvent, screenId).finally(() => {
        pending -= 1;
      })
    );
    queue = next.catch(() => undefined);
    return next;
  };

  return { list, snapshot, run };
};
