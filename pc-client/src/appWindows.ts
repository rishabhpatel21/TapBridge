import crypto from 'crypto';
import { execFile } from 'child_process';
import path from 'path';
import type { DiscoveredApp } from './types';
import { candidateNames, normalizeProcessName } from './runningApps';

/**
 * Lets a paired phone see which apps have windows open on a Windows PC, bring one to the front,
 * close it, or force close it. The phone only ever sends an app id and one of three fixed
 * actions. The id is looked up in a fresh list on the PC, and the program path that belongs to
 * it goes to PowerShell through an environment variable, never as script text. Window titles
 * (they can hold document names), paths and process ids stay inside this file: none of them is
 * sent to the phone or written to a log.
 */
export const RUNNING_APP_ACTIONS = ['focus', 'close', 'force_close'] as const;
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
};

export type RunningAppResultCode =
  'closing_off' | 'not_running' | 'still_open' | 'blocked' | 'cooldown' | 'failed';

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
};

export type ScriptRequest = { mode: 'list' } | { mode: RunningAppAction; exePath: string };

export const MAX_RUNNING_APPS = 50;
export const MAX_RUNNING_APP_ID_LENGTH = 128;
export const MAX_PENDING_ACTIONS = 3;
export const MAX_KNOWN_IDS = 200;
export const CLOSE_COOLDOWN_MS = 1_000;
export const LIST_REUSE_MS = 1_000;
export const SCRIPT_TIMEOUT_MS = 8_000;
const SCRIPT_MAX_BYTES = 1024 * 1024;
const MAX_NAME_LENGTH = 60;
const OPAQUE_ID_HEX_LENGTH = 16;

export const MESSAGE_STILL_OPEN = 'Still open. Check your PC.';
export const MESSAGE_FOCUS_BLOCKED =
  "Windows kept it in the background. Click it on your PC's taskbar.";
export const MESSAGE_ACCESS_DENIED = "Windows doesn't let TapBridge control this app.";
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

// ------------------------------------------------------------------------ PowerShell script

/**
 * The only script that ever runs. Values come in through two environment variables:
 * TAPBRIDGE_WIN_MODE (list, focus, close, force_close) and TAPBRIDGE_WIN_EXE (a program path).
 * It acts only on windows whose process has exactly that path. Windows Store apps live inside
 * an ApplicationFrameHost window; the real process is the owner of its CoreWindow child, and
 * the frame host itself is never used.
 */
const CSHARP_SOURCE = `
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public class TBWin {
  public string exe { get; set; }
  public int pid { get; set; }
  public string desc { get; set; }
  public bool iconic { get; set; }
  public bool front { get; set; }
  public long hwnd { get; set; }
}

public static class TBW {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumProc p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder sb, int max);
  [DllImport("user32.dll", SetLastError = true)] static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out int value, int size);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder sb, ref int size);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateProcess(IntPtr h, uint code);

  const uint PROCESS_TERMINATE = 0x0001;
  const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
  const int ERROR_ACCESS_DENIED = 5;
  const uint WM_CLOSE = 0x0010;
  const int SW_RESTORE = 9;
  const byte VK_F24 = 0x87;
  const uint KEYEVENTF_KEYUP = 0x0002;
  const int WaitStepMs = 50;
  const int CloseWaitMs = 2000;
  const int ForceWaitMs = 1000;
  const int GWL_EXSTYLE = -20;
  const int WS_EX_TOOLWINDOW = 0x80;
  const int WS_EX_APPWINDOW = 0x40000;

  static string PathOfHandle(IntPtr handle) {
    var sb = new StringBuilder(1024);
    int size = sb.Capacity;
    return QueryFullProcessImageName(handle, 0, sb, ref size) ? sb.ToString() : null;
  }

  static string PathOfPid(uint pid) {
    IntPtr handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
    if (handle == IntPtr.Zero) return null;
    try { return PathOfHandle(handle); } finally { CloseHandle(handle); }
  }

  static bool SamePath(string a, string b) {
    return a != null && b != null && string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
  }

  static bool IsFrameHost(string exe) {
    return exe != null && exe.EndsWith("\\\\ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase);
  }

  static uint CoreWindowPid(IntPtr frame, uint framePid) {
    uint found = 0;
    EnumChildWindows(frame, delegate(IntPtr child, IntPtr l) {
      var cls = new StringBuilder(80);
      GetClassName(child, cls, cls.Capacity);
      if (cls.ToString() != "Windows.UI.Core.CoreWindow") return true;
      uint owner;
      GetWindowThreadProcessId(child, out owner);
      if (owner == framePid) return true;
      found = owner;
      return false;
    }, IntPtr.Zero);
    return found;
  }

  // The program that really owns a window. Zero and null when it cannot be told.
  static string Resolve(IntPtr h, out uint pid) {
    GetWindowThreadProcessId(h, out pid);
    string exe = PathOfPid(pid);
    if (!IsFrameHost(exe)) return exe;
    uint real = CoreWindowPid(h, pid);
    if (real == 0) { pid = 0; return null; }
    pid = real;
    return PathOfPid(real);
  }

  static string Description(string exe) {
    try { return FileVersionInfo.GetVersionInfo(exe).FileDescription ?? ""; } catch { return ""; }
  }

  public static List<TBWin> List() {
    var rows = new List<TBWin>();
    var descriptions = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
    IntPtr front = GetForegroundWindow();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true;
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      int ex = GetWindowLong(h, GWL_EXSTYLE);
      bool appWindow = (ex & WS_EX_APPWINDOW) != 0;
      if ((ex & WS_EX_TOOLWINDOW) != 0 && !appWindow) return true;
      if (GetWindow(h, 4) != IntPtr.Zero && !appWindow) return true;
      uint pid;
      string exe = Resolve(h, out pid);
      if (exe == null) return true;
      string desc;
      if (!descriptions.TryGetValue(exe, out desc)) { desc = Description(exe); descriptions[exe] = desc; }
      rows.Add(new TBWin { exe = exe, pid = (int)pid, desc = desc, iconic = IsIconic(h), front = h == front, hwnd = h.ToInt64() });
      return true;
    }, IntPtr.Zero);
    return rows;
  }

  // Windows lets a process take the foreground only soon after it received input. A tap of F24,
  // a key nothing uses and which opens no menu, counts as that input. The Alt key is not used.
  static void TapSpareKey() {
    keybd_event(VK_F24, 0, 0, UIntPtr.Zero);
    keybd_event(VK_F24, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
  }

  static string Focus(List<TBWin> own, string exe) {
    IntPtr target = new IntPtr(own[0].hwnd);
    if (IsIconic(target)) ShowWindow(target, SW_RESTORE);
    TapSpareKey();
    SetForegroundWindow(target);
    if (GetForegroundWindow() != target) {
      uint fgOwner;
      uint fgThread = GetWindowThreadProcessId(GetForegroundWindow(), out fgOwner);
      uint me = GetCurrentThreadId();
      bool attached = fgThread != 0 && fgThread != me && AttachThreadInput(me, fgThread, true);
      BringWindowToTop(target);
      SetForegroundWindow(target);
      if (attached) AttachThreadInput(me, fgThread, false);
    }
    Thread.Sleep(120);
    uint fgPid;
    return SamePath(Resolve(GetForegroundWindow(), out fgPid), exe) ? "ok" : "blocked";
  }

  // Closed means the handle is no longer a window or the window is no longer visible.
  static bool AllGone(List<TBWin> own) {
    foreach (var w in own) {
      IntPtr h = new IntPtr(w.hwnd);
      if (IsWindow(h) && IsWindowVisible(h)) return false;
    }
    return true;
  }

  static bool WaitUntilGone(List<TBWin> own, int limitMs) {
    for (int waited = 0; ; waited += WaitStepMs) {
      if (AllGone(own)) return true;
      if (waited >= limitMs) return false;
      Thread.Sleep(WaitStepMs);
    }
  }

  static string Close(List<TBWin> own) {
    int posted = 0;
    bool denied = false;
    foreach (var w in own) {
      if (PostMessage(new IntPtr(w.hwnd), WM_CLOSE, IntPtr.Zero, IntPtr.Zero)) posted++;
      else if (Marshal.GetLastWin32Error() == ERROR_ACCESS_DENIED) denied = true;
    }
    if (posted == 0) return denied ? "denied" : "failed";
    return WaitUntilGone(own, CloseWaitMs) ? "ok" : "still_open";
  }

  static string ForceClose(List<TBWin> own, string exe) {
    var seen = new HashSet<int>();
    bool ended = false;
    bool denied = false;
    foreach (var w in own) {
      if (!seen.Add(w.pid)) continue;
      IntPtr handle = OpenProcess(PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION, false, (uint)w.pid);
      if (handle == IntPtr.Zero) {
        if (Marshal.GetLastWin32Error() == ERROR_ACCESS_DENIED) denied = true;
        continue;
      }
      try {
        // Read the path from the very handle that will be ended, so a reused pid cannot slip in.
        if (!SamePath(PathOfHandle(handle), exe)) continue;
        if (TerminateProcess(handle, 1)) ended = true;
        else if (Marshal.GetLastWin32Error() == ERROR_ACCESS_DENIED) denied = true;
      } finally { CloseHandle(handle); }
    }
    if (ended) return WaitUntilGone(own, ForceWaitMs) ? "ok" : "still_open";
    return denied ? "denied" : "failed";
  }

  public static string Run(string mode, string exe) {
    var own = new List<TBWin>();
    foreach (var w in List()) if (SamePath(w.exe, exe)) own.Add(w);
    if (own.Count == 0) return "not_found";
    if (mode == "focus") return Focus(own, exe);
    if (mode == "close") return Close(own);
    if (mode == "force_close") return ForceClose(own, exe);
    return "failed";
  }
}
`;

export const WINDOWS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
${CSHARP_SOURCE}
'@
$mode = $env:TAPBRIDGE_WIN_MODE
$exe = $env:TAPBRIDGE_WIN_EXE
if ($mode -eq 'list') {
  $rows = @([TBW]::List() | ForEach-Object { [pscustomobject]@{ exe = $_.exe; pid = $_.pid; desc = $_.desc; iconic = $_.iconic; front = $_.front } })
  ConvertTo-Json -Compress -InputObject $rows
} else {
  ConvertTo-Json -Compress -InputObject @{ status = [TBW]::Run($mode, $exe) }
}
`;

export type PowerShellCommand = { file: string; args: string[]; env: Record<string, string> };

export const buildPowerShellCommand = (request: ScriptRequest): PowerShellCommand => ({
  file: 'powershell.exe',
  args: [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    Buffer.from(WINDOWS_SCRIPT, 'utf16le').toString('base64')
  ],
  env: {
    TAPBRIDGE_WIN_MODE: request.mode,
    TAPBRIDGE_WIN_EXE: request.mode === 'list' ? '' : request.exePath
  }
});

/** Runs the fixed script and returns what it printed. Rejects on a timeout or a failure. */
export const runPowerShell = (request: ScriptRequest): Promise<string> =>
  new Promise((resolve, reject) => {
    const command = buildPowerShellCommand(request);
    execFile(
      command.file,
      command.args,
      {
        timeout: SCRIPT_TIMEOUT_MS,
        maxBuffer: SCRIPT_MAX_BYTES,
        windowsHide: true,
        encoding: 'utf8',
        env: { ...process.env, ...command.env }
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    );
  });

// ------------------------------------------------------------------------------- the module

export type AppWindowsEvent = { action: 'close' | 'force_close'; app: string; ok: boolean };

export type AppWindowsDeps = {
  runScript?: (request: ScriptRequest) => Promise<string>;
  now?: () => number;
  discoveredApps?: () => Promise<Pick<DiscoveredApp, 'id' | 'name' | 'target'>[]>;
  /** The server's own program and its parent, which are never listed or acted on. */
  self?: { execPath: string; pid: number; parentPid: number };
  isClosingEnabled?: () => boolean;
  platform?: NodeJS.Platform;
  /** Called after each close and force close, with the app name and outcome only. */
  onEvent?: (event: AppWindowsEvent) => void;
};

export type AppWindows = {
  list(): Promise<RunningApp[]>;
  run(
    action: RunningAppAction,
    id: string,
    isAllowed: () => boolean,
    onEvent?: (event: AppWindowsEvent) => void
  ): Promise<RunningAppResult>;
};

type Entry = { app: RunningApp; exePath: string };
type KnownApp = { exePath: string; name: string };

const baseName = (exePath: string): string => path.win32.basename(exePath);

const isExcludedName = (exePath: string): boolean =>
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

const parseRows = (output: string): WindowRow[] => {
  const parsed: unknown = JSON.parse(output.trim() || '[]');
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.filter(isRow).map((row) => ({
    exe: row.exe,
    pid: row.pid,
    desc: typeof row.desc === 'string' ? row.desc : '',
    iconic: row.iconic,
    front: row.front
  }));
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

  const readRows = async (): Promise<WindowRow[]> => parseRows(await runScript({ mode: 'list' }));

  const build = async (rows: WindowRow[]): Promise<Entry[]> => {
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
          windows: group.rows.length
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

  const readEntries = async (): Promise<Entry[]> => {
    const entries = await build(await readRows());
    remember(entries);
    return entries;
  };

  /** The program path must still pass the exclusions, whatever was remembered. */
  const isActable = (exePath: string): boolean =>
    !isExcludedName(exePath) && exePath.toLowerCase() !== self.execPath.toLowerCase();

  // One PowerShell run serves everyone who asks within a second.
  let cached: { at: number; entries: Promise<Entry[]> } | null = null;
  const sharedEntries = (): Promise<Entry[]> => {
    if (cached && now() - cached.at < LIST_REUSE_MS) return cached.entries;
    const entries = readEntries();
    const slot = { at: now(), entries };
    cached = slot;
    entries.catch(() => {
      if (cached === slot) cached = null;
    });
    return entries;
  };

  const list = async (): Promise<RunningApp[]> => {
    if (platform !== 'win32') throw new Error(MESSAGE_UNAVAILABLE);
    try {
      return (await sharedEntries()).map((entry) => ({ ...entry.app }));
    } catch {
      throw new Error(MESSAGE_LIST_FAILED);
    }
  };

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
    onEvent: ((event: AppWindowsEvent) => void) | undefined
  ): Promise<RunningAppResult> => {
    if (platform !== 'win32') return outcome('failed', MESSAGE_UNAVAILABLE);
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
      onEvent?.({ action, app: program.name, ok: result.ok });
    }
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
    onEvent: ((event: AppWindowsEvent) => void) | undefined = deps.onEvent
  ): Promise<RunningAppResult> => {
    // Each action can take a second, so a phone cannot stack up PowerShell runs.
    if (pending >= MAX_PENDING_ACTIONS) return Promise.resolve(outcome('cooldown', MESSAGE_BUSY));
    pending += 1;
    const next = queue.then(() =>
      execute(action, id, isAllowed, onEvent).finally(() => {
        pending -= 1;
      })
    );
    queue = next.catch(() => undefined);
    return next;
  };

  return { list, run };
};
