import path from 'path';
import { execFile } from 'child_process';
import type { LaunchResult, ResolvedLauncher } from './launcher';
import { isExcludedName } from './appWindows';
import { candidateNames, normalizeProcessName } from './runningApps';
import { buildScreens } from './screens';
import type {
  HelperLayout,
  MoveOpenResult,
  PlaceRequest,
  PlaceResult,
  PlaceResultCode
} from './placementTypes';
import { createProcessHelper } from './placementHelper';
import { SAME_LAYOUT } from './placementTypes';

/**
 * Puts the window of a freshly launched app on the screen and in the layout a phone asked for.
 * All matching happens here; the PowerShell helper only lists windows and moves one by its
 * number. Window titles, program paths and process ids stay inside this file and the helper:
 * none of them reaches a phone or a log. Every move is checked again against the phone's
 * sign-in and the owner's switch right before it happens.
 */

export type HelperWindow = {
  n: number;
  exe: string;
  started: number;
  iconic: boolean;
  front: boolean;
  /** Whether the window has a sizing frame. A splash or a small fixed app does not. */
  sizable: boolean;
  monitor: number;
};

export type HelperSnapshot = { windows: HelperWindow[]; screens: unknown };

export type MoveCommand = {
  window: number;
  monitor: number;
  adapter: string;
  layout: HelperLayout;
  dry?: boolean;
};

export type MoveAnswer = { status: string; aligned: boolean };

export type PlacementHelper = {
  /** Resolves when the helper has compiled its code and can take commands. */
  ready(): Promise<void>;
  /** False once the helper has ended. A helper without this is taken to be alive. */
  alive?(): boolean;
  list(): Promise<HelperSnapshot>;
  move(command: MoveCommand): Promise<MoveAnswer>;
  close(): void;
};

export const MAX_PLACEMENTS = 12;
export const HELPER_READY_TIMEOUT_MS = 4_000;
export const HELPER_IDLE_MS = 15_000;
export const POLL_INTERVAL_MS = 250;
export const WINDOW_WAIT_MS = 8_000;
export const EXISTING_WINDOW_AFTER_MS = 3_000;
export const MOVE_SETTLE_MS = 600;
export const MAX_REMOVES = 2;
export const WATCH_AFTER_MOVE_MS = 3_000;
/** While no sizable window is held, a placement keeps watching until this long after launch. */
export const EXTENDED_WATCH_MS = 20_000;
const START_TOLERANCE_MS = 1_000;
/** A window one placement moved stays reserved for a while after that placement ends. */
const CLAIM_KEEP_MS = 30_000;
const MAX_CLAIMS = 200;

export const PLACE_MESSAGES = {
  moved: 'Moved.',
  moving_off: 'Moving windows is off on your PC.',
  no_window: "Opened, but couldn't find its window to move it.",
  failed: "Opened, but couldn't move it.",
  fullscreen: 'Full-screen apps are left where they are.',
  blocked: "Windows doesn't let TapBridge move this app.",
  screen_missing: "That screen isn't available, so it went to your main screen."
} as const;

const fail = (code: PlaceResultCode): PlaceResult => ({
  ok: false,
  code,
  message: PLACE_MESSAGES[code]
});

export type PlacementDeps = {
  createHelper?: () => PlacementHelper;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  platform?: NodeJS.Platform;
  isMovingEnabled?: () => boolean;
  /** The program that opens websites, or null when it cannot be told. */
  defaultBrowserPath?: () => Promise<string | null>;
  /** The server's own program, never moved. */
  selfPath?: string;
  readyTimeoutMs?: number;
  idleMs?: number;
};

export type PlacementRun = {
  /** Resolves with the launch outcome as soon as the launch ends, without waiting for the move. */
  launched: Promise<LaunchResult>;
  /** The move outcome, or null when there is nothing to tell the phone. Never rejects. */
  placed: Promise<PlaceResult | null>;
};

export type PlacementInput = {
  launcher: ResolvedLauncher;
  place: PlaceRequest;
  execute: () => Promise<LaunchResult>;
  /** False once the phone is gone or no longer signed in. */
  isAllowed: () => boolean;
  /** Who asked: the device and the launch id. A window it moved stays its own for a while. */
  owner?: string;
};

export type MoveOpenInput = {
  /** The program path of the app to move (already checked against the exclusions by the caller). */
  exePath: string;
  screenId: string;
  isAllowed: () => boolean;
};

export type WindowPlacement = {
  run(input: PlacementInput): PlacementRun;
  /**
   * Moves the front-most window of an app that is already open to a screen, keeping its state.
   * An unknown screen moves nothing (unlike a launch, which falls back to the main screen).
   */
  moveOpen(input: MoveOpenInput): Promise<MoveOpenResult>;
  /** Ends the helper. Pending placements stop without moving anything. */
  dispose(): void;
};

type Target = { exePath: string | null; names: string[]; packageRe: RegExp | null };

const APPS_FOLDER_PREFIX = 'shell:AppsFolder\\';

/** A Store app is launched by its family name. Its program lives in that package's folder. */
export const storePackagePattern = (command: string): RegExp | null => {
  if (!command.startsWith(APPS_FOLDER_PREFIX)) return null;
  const family = /^([\w.-]+)_([a-z0-9]+)!/i.exec(command.slice(APPS_FOLDER_PREFIX.length));
  if (!family) return null;
  const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `\\\\windowsapps\\\\${escape(family[1])}_[^\\\\]*__${escape(family[2])}\\\\`,
    'i'
  );
};

const baseName = (exePath: string): string => path.win32.basename(exePath);
const sameExe = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const isAbsoluteExe = (command: string): boolean =>
  path.win32.isAbsolute(command) && /\.exe$/i.test(command);

const targetOf = (launcher: ResolvedLauncher, browserPath: string | null): Target => {
  if (launcher.kind === 'website') {
    return browserPath
      ? {
          exePath: browserPath,
          names: [normalizeProcessName(baseName(browserPath))],
          packageRe: null
        }
      : { exePath: null, names: [], packageRe: null };
  }
  const names = candidateNames({
    id: launcher.id,
    name: launcher.name,
    target: launcher.command
  });
  return {
    exePath: isAbsoluteExe(launcher.command) ? launcher.command : null,
    names,
    packageRe: storePackagePattern(launcher.command)
  };
};

const matches = (window: HelperWindow, target: Target): boolean =>
  (target.exePath !== null && sameExe(window.exe, target.exePath)) ||
  (target.packageRe !== null && target.packageRe.test(window.exe)) ||
  target.names.includes(normalizeProcessName(baseName(window.exe)));

const isWindowRow = (value: unknown): value is HelperWindow => {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.n === 'number' &&
    typeof row.exe === 'string' &&
    row.exe.length > 0 &&
    typeof row.started === 'number' &&
    typeof row.iconic === 'boolean' &&
    typeof row.front === 'boolean' &&
    (row.sizable === undefined || typeof row.sizable === 'boolean') &&
    typeof row.monitor === 'number'
  );
};

export const validWindows = (value: unknown): HelperWindow[] =>
  Array.isArray(value)
    ? value.filter(isWindowRow).map((row) => ({ ...row, sizable: row.sizable !== false }))
    : [];

type ChosenScreen = { monitor: number; adapter: string; missing: boolean };

/** The raw monitor for a screen id. An unknown id gives the main screen (number 1). */
export const chooseScreen = (rawScreens: unknown, screenId: string): ChosenScreen | null => {
  const list = buildScreens(rawScreens);
  if (list.screens.length === 0 || !Array.isArray(rawScreens)) return null;
  const rawIndexOf = (id: string): number | undefined => {
    for (const [index, value] of list.idByMonitor) if (value === id) return index;
    return undefined;
  };
  const wanted = rawIndexOf(screenId);
  const index = wanted ?? rawIndexOf(list.screens[0].id);
  if (index === undefined) return null;
  const adapter = (rawScreens[index] as { adapter?: unknown } | undefined)?.adapter;
  if (typeof adapter !== 'string') return null;
  return { monitor: index, adapter, missing: wanted === undefined };
};

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const runFile = (file: string, args: string[]): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 3_000, windowsHide: true }, (error, stdout) =>
      error ? reject(error) : resolve(stdout)
    );
  });

const lastRegistryValue = (output: string): string | null => {
  const match = /REG_\w+\s+(.+)\s*$/m.exec(output);
  return match ? match[1].trim() : null;
};

/** The program that opens https links, from the registry. Null when anything is unusual. */
export const readDefaultBrowserPath = async (): Promise<string | null> => {
  try {
    const choice = await runFile('reg.exe', [
      'query',
      'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoice',
      '/v',
      'ProgId'
    ]);
    const progId = lastRegistryValue(choice);
    if (!progId || !/^[\w.-]+$/.test(progId)) return null;
    const command = lastRegistryValue(
      await runFile('reg.exe', ['query', `HKCR\\${progId}\\shell\\open\\command`, '/ve'])
    );
    const exe = command ? (/^"([^"]+)"/.exec(command)?.[1] ?? /^(\S+)/.exec(command)?.[1]) : null;
    return exe && isAbsoluteExe(exe) ? exe : null;
  } catch {
    return null;
  }
};

export const createWindowPlacement = (deps: PlacementDeps = {}): WindowPlacement => {
  const createHelper = deps.createHelper ?? (() => createProcessHelper());
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const platform = deps.platform ?? process.platform;
  const isMovingEnabled = deps.isMovingEnabled ?? (() => false);
  const browserPath = deps.defaultBrowserPath ?? readDefaultBrowserPath;
  const selfPath = (deps.selfPath ?? process.execPath).toLowerCase();
  const readyTimeoutMs = deps.readyTimeoutMs ?? HELPER_READY_TIMEOUT_MS;
  const idleMs = deps.idleMs ?? HELPER_IDLE_MS;

  let helper: PlacementHelper | null = null;
  let helperReady: Promise<void> | null = null;
  let active = 0;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  /** Window numbers some owner has taken, so no other owner takes the same one. */
  const claims = new Map<number, { until: number; owner: string }>();
  let anonymous = 0;
  const isClaimed = (n: number, owner: string): boolean => {
    const claim = claims.get(n);
    if (!claim) return false;
    if (claim.until <= now()) {
      claims.delete(n);
      return false;
    }
    return claim.owner !== owner;
  };
  let inFlight: Promise<HelperSnapshot> | null = null;
  /** Windows a move of an open app took over: running placements must not move them back. */
  const released = new Set<number>();

  const stopIdleTimer = (): void => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
  };

  const endHelper = (): void => {
    stopIdleTimer();
    const old = helper;
    helper = null;
    helperReady = null;
    inFlight = null;
    released.clear();
    try {
      old?.close();
    } catch {
      // The helper is gone either way.
    }
  };

  const release = (): void => {
    active = Math.max(0, active - 1);
    if (active > 0 || disposed) return;
    stopIdleTimer();
    idleTimer = setTimeout(endHelper, idleMs);
    idleTimer.unref?.();
  };

  const acquire = (): PlacementHelper => {
    stopIdleTimer();
    active += 1;
    // A helper that has ended is never handed out again.
    if (helper && helper.alive && !helper.alive()) endHelper();
    if (!helper) {
      helper = createHelper();
      const started = helper;
      helperReady = started.ready().catch((error: unknown) => {
        // A helper that failed to start must not be reused.
        if (helper === started) endHelper();
        throw error;
      });
      helperReady.catch(() => undefined);
    }
    return helper;
  };

  /** One list at a time is shared by everyone who asks while it is running. */
  const listShared = (current: PlacementHelper): Promise<HelperSnapshot> => {
    if (inFlight) return inFlight;
    const pending = current.list().finally(() => {
      if (inFlight === pending) inFlight = null;
    });
    inFlight = pending;
    return pending;
  };

  const isExcluded = (exe: string): boolean =>
    isExcludedName(exe) ||
    exe.toLowerCase() === selfPath ||
    normalizeProcessName(baseName(exe)).startsWith('tapbridge');

  const withTimeout = async (promise: Promise<void>, ms: number): Promise<boolean> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), ms);
    });
    try {
      return await Promise.race([promise.then(() => true), timeout]);
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  type Session = {
    input: PlacementInput;
    helper: PlacementHelper;
    target: Target;
    owner: string;
    chosen: ChosenScreen;
    before: Set<number>;
    launchedAt: number;
  };

  /** True while the move may go on. The switch answers with its own result. */
  const gate = (input: PlacementInput): PlaceResult | 'stop' | null => {
    if (disposed || !input.isAllowed()) return 'stop';
    if (!isMovingEnabled()) return fail('moving_off');
    return null;
  };

  const translate = (status: string): PlaceResult => {
    if (status === 'fullscreen') return fail('fullscreen');
    if (status === 'denied') return fail('blocked');
    if (status === 'no_window') return fail('no_window');
    return fail('failed');
  };

  /** Moves one window, then watches that it stays, moving it again if the app moves itself back. */
  const moveWindow = async (
    session: Session,
    window: HelperWindow
  ): Promise<PlaceResult | 'stop'> => {
    const { helper: current, input, chosen } = session;
    const command: MoveCommand = {
      window: window.n,
      monitor: chosen.monitor,
      adapter: chosen.adapter,
      layout: input.place.layout
    };
    let outcome: PlaceResult = fail('failed');
    for (let attempt = 0; attempt <= MAX_REMOVES; attempt += 1) {
      if (released.has(window.n)) return outcome;
      const blocked = gate(input);
      if (blocked) return blocked;
      let answer: MoveAnswer;
      try {
        answer = await current.move(command);
      } catch {
        return fail('failed');
      }
      if (answer.status !== 'ok') return translate(answer.status);
      outcome = chosen.missing
        ? { ok: true, code: 'screen_missing', message: PLACE_MESSAGES.screen_missing }
        : { ok: true, message: PLACE_MESSAGES.moved };
      await sleep(MOVE_SETTLE_MS);
      if (attempt === MAX_REMOVES || released.has(window.n)) break;
      try {
        const check = await current.move({ ...command, dry: true });
        if (check.status !== 'ok' || check.aligned) break;
      } catch {
        break;
      }
    }
    return outcome;
  };

  const newWindows = (session: Session, windows: HelperWindow[]): HelperWindow[] =>
    windows.filter(
      (window) =>
        !session.before.has(window.n) &&
        !isClaimed(window.n, session.owner) &&
        !isExcluded(window.exe)
    );

  const claimFirst = (candidates: HelperWindow[], owner: string): HelperWindow | null => {
    const first = candidates[0];
    if (!first) return null;
    if (claims.size > MAX_CLAIMS) for (const n of [...claims.keys()]) isClaimed(n, owner);
    claims.set(first.n, { until: Number.POSITIVE_INFINITY, owner });
    released.delete(first.n);
    return first;
  };

  const fallbackWindow = (session: Session, windows: HelperWindow[]): HelperWindow | null => {
    // Only when nothing else is waiting, or the new window could belong to someone else.
    if (active !== 1) return null;
    const fresh = newWindows(session, windows).filter(
      (window) => window.started >= session.launchedAt - START_TOLERANCE_MS
    );
    return fresh.length === 1 ? claimFirst(fresh, session.owner) : null;
  };

  /**
   * An app that was already open: only its front-most window counts. If another owner has that
   * one, nothing is moved, because any other window of the program may be one the person is using.
   */
  const existingWindow = (session: Session, windows: HelperWindow[]): HelperWindow | null => {
    const candidates = windows.filter(
      (window) => !isExcluded(window.exe) && matches(window, session.target)
    );
    const frontMost = candidates.find((window) => window.front) ?? candidates[0];
    if (!frontMost || isClaimed(frontMost.n, session.owner)) return null;
    return claimFirst([frontMost], session.owner);
  };

  const track = async (session: Session): Promise<PlaceResult | null> => {
    const taken: number[] = [];
    let last: PlaceResult | null = null;
    let movedAt = 0;
    try {
      const deadline = session.launchedAt + WINDOW_WAIT_MS;
      for (;;) {
        const nowMs = now();
        let windows: HelperWindow[];
        try {
          windows = validWindows((await listShared(session.helper)).windows);
        } catch {
          return last ?? fail('failed');
        }
        const stop = gate(session.input);
        if (stop) return stop === 'stop' ? null : stop;
        // A further window is taken only when every window taken so far is gone or cannot be
        // resized (a splash); then only a window that can be resized, unless all are gone.
        const alive = windows.filter((window) => taken.includes(window.n));
        const holdsSizable = alive.some((window) => window.sizable);
        let pick = holdsSizable
          ? null
          : claimFirst(
              newWindows(session, windows).filter(
                (window) =>
                  matches(window, session.target) && (alive.length === 0 || window.sizable)
              ),
              session.owner
            );
        const elapsed = nowMs - session.launchedAt;
        if (!pick && taken.length === 0 && elapsed >= EXISTING_WINDOW_AFTER_MS) {
          pick = existingWindow(session, windows);
        }
        if (!pick && taken.length === 0 && nowMs >= deadline) {
          pick = fallbackWindow(session, windows);
        }
        if (pick) {
          taken.push(pick.n);
          const result = await moveWindow(session, pick);
          if (result === 'stop') return null;
          last = result;
          movedAt = now();
          if (!result.ok) return result;
        } else if (taken.length === 0) {
          if (nowMs >= deadline) return fail('no_window');
        } else if (holdsSizable) {
          if (now() - movedAt >= WATCH_AFTER_MOVE_MS) return last;
        } else if (now() >= session.launchedAt + EXTENDED_WATCH_MS) {
          // The window is gone or cannot be resized: a bigger one may still come.
          return last;
        }
        await sleep(POLL_INTERVAL_MS);
      }
    } finally {
      for (const n of taken) {
        claims.set(n, { until: now() + CLAIM_KEEP_MS, owner: session.owner });
      }
    }
  };

  const run = (input: PlacementInput): PlacementRun => {
    const skip = (result: PlaceResult | null): PlacementRun => ({
      launched: input.execute(),
      placed: Promise.resolve(result)
    });
    if (platform !== 'win32') return skip(fail('failed'));
    if (!isMovingEnabled()) return skip(fail('moving_off'));
    if (active >= MAX_PLACEMENTS) return skip(fail('failed'));

    const current = acquire();
    let launchedResolve!: (result: LaunchResult) => void;
    const launched = new Promise<LaunchResult>((resolve) => {
      launchedResolve = resolve;
    });
    let launchStarted = false;
    const launchOnce = async (): Promise<LaunchResult> => {
      launchStarted = true;
      try {
        const result = await input.execute();
        launchedResolve(result);
        return result;
      } catch (error) {
        const failed: LaunchResult = { status: 'failed', message: 'Failed to launch process' };
        launchedResolve(failed);
        void error;
        return failed;
      }
    };

    const placed = (async (): Promise<PlaceResult | null> => {
      try {
        const ready = helperReady ? await withTimeout(helperReady, readyTimeoutMs) : false;
        let before: HelperSnapshot | null = null;
        if (ready) {
          try {
            before = await listShared(current);
          } catch {
            before = null;
          }
        }
        const target = targetOf(
          input.launcher,
          input.launcher.kind === 'website' ? await browserPath() : null
        );
        const launchedAt = now();
        const result = await launchOnce();
        if (!before) return result.status === 'failed' ? null : fail('failed');
        if (result.status === 'failed') return null;
        const chosen = chooseScreen(before.screens, input.place.screenId);
        if (!chosen) return fail('failed');
        const session: Session = {
          input,
          helper: current,
          target,
          owner: input.owner ?? `anonymous:${(anonymous += 1)}`,
          chosen,
          before: new Set(validWindows(before.windows).map((window) => window.n)),
          launchedAt
        };
        return await track(session);
      } catch {
        return fail('failed');
      } finally {
        if (!launchStarted) void launchOnce();
        release();
      }
    })();
    return { launched, placed };
  };

  const moveOpen = async (input: MoveOpenInput): Promise<MoveOpenResult> => {
    const failed: MoveOpenResult = { ok: false, code: 'failed' };
    if (platform !== 'win32' || disposed || !input.isAllowed()) return failed;
    if (!isMovingEnabled()) return { ok: false, code: 'moving_off' };
    if (active >= MAX_PLACEMENTS) return failed;
    const current = acquire();
    try {
      const ready = helperReady ? await withTimeout(helperReady, readyTimeoutMs) : false;
      if (!ready) return failed;
      let snapshot: HelperSnapshot;
      try {
        snapshot = await listShared(current);
      } catch {
        return failed;
      }
      const chosen = chooseScreen(snapshot.screens, input.screenId);
      if (!chosen) return failed;
      if (chosen.missing) return { ok: false, code: 'screen_missing' };
      const candidates = validWindows(snapshot.windows).filter(
        (window) => !isExcluded(window.exe) && sameExe(window.exe, input.exePath)
      );
      const frontMost = candidates.find((window) => window.front) ?? candidates[0];
      if (!frontMost) return { ok: false, code: 'no_window' };
      const command: MoveCommand = {
        window: frontMost.n,
        monitor: chosen.monitor,
        adapter: chosen.adapter,
        layout: SAME_LAYOUT
      };
      // The last look before the move: the phone may be gone or the switch off by now.
      const stop = gate({ isAllowed: input.isAllowed } as PlacementInput);
      if (stop === 'stop') return failed;
      if (stop) return { ok: false, code: 'moving_off' };
      released.add(frontMost.n);
      // Moved only counts when the last look says the window is where it should be.
      let aligned = false;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        let answer: MoveAnswer;
        try {
          answer = await current.move(command);
        } catch {
          return failed;
        }
        if (answer.status !== 'ok') {
          const code = translate(answer.status).code as MoveOpenResult['code'];
          return { ok: false, code };
        }
        await sleep(MOVE_SETTLE_MS);
        try {
          const check = await current.move({ ...command, dry: true });
          aligned = check.status === 'ok' && check.aligned === true;
        } catch {
          aligned = false;
        }
        if (aligned || attempt === 1) break;
        if (gate({ isAllowed: input.isAllowed } as PlacementInput)) return failed;
      }
      return aligned ? { ok: true } : failed;
    } catch {
      return failed;
    } finally {
      release();
    }
  };

  const dispose = (): void => {
    disposed = true;
    endHelper();
  };

  return { run, moveOpen, dispose };
};
