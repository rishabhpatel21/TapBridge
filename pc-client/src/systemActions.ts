import { execFile } from 'child_process';

/**
 * Fixed set of PC actions a paired phone may trigger. Nothing here accepts text from the
 * client: the phone sends one of these names and the server maps it to a hard-coded command.
 */
export const SYSTEM_ACTIONS = [
  'media.play_pause',
  'media.next',
  'media.previous',
  'volume.up',
  'volume.down',
  'volume.mute',
  'system.lock',
  'system.sleep'
] as const;

export type SystemAction = (typeof SYSTEM_ACTIONS)[number];
export type SystemActionGroup = 'media' | 'volume' | 'power' | 'apps' | 'windows';

export type SystemActionsConfig = {
  /** Play/pause, next, previous. On by default. */
  media?: boolean;
  /** Volume up, down, mute. On by default. */
  volume?: boolean;
  /** Lock and sleep. Off until the PC owner turns it on. */
  power?: boolean;
  /** Close and force close apps from the phone. Off until the PC owner turns it on. */
  apps?: boolean;
  /** Move windows to a chosen screen after a launch. Off until the PC owner turns it on. */
  windows?: boolean;
};

export const validateSystemActionsConfig = (value: unknown): void => {
  if (value === undefined) return;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid config. Expected systemActions to be an object.');
  }
  for (const [key, setting] of Object.entries(value)) {
    if (
      key !== 'media' &&
      key !== 'volume' &&
      key !== 'power' &&
      key !== 'apps' &&
      key !== 'windows'
    ) {
      throw new Error(`Invalid config. Unknown systemActions option "${key}".`);
    }
    if (typeof setting !== 'boolean') {
      throw new Error(`Invalid config. Expected boolean systemActions.${key}.`);
    }
  }
};

export const SYSTEM_ACTION_TIMEOUT_MS = 5_000;
export const POWER_ACTION_COOLDOWN_MS = 5_000;

export const isSystemAction = (value: unknown): value is SystemAction =>
  typeof value === 'string' && (SYSTEM_ACTIONS as readonly string[]).includes(value);

/** Closing apps is a separate owner opt-in; bringing an app to the front never needs it. */
export const isAppsEnabled = (config: SystemActionsConfig | undefined): boolean =>
  config?.apps === true;

/** Moving windows is a separate owner opt-in. */
export const isWindowsEnabled = (config: SystemActionsConfig | undefined): boolean =>
  config?.windows === true;

export const actionGroup = (action: SystemAction): SystemActionGroup => {
  if (action.startsWith('media.')) return 'media';
  if (action.startsWith('volume.')) return 'volume';
  return 'power';
};

export const isActionEnabled = (
  action: SystemAction,
  config: SystemActionsConfig | undefined
): boolean => {
  const group = actionGroup(action);
  if (group === 'power') return config?.power === true;
  return config?.[group] !== false;
};

export const listEnabledActions = (config: SystemActionsConfig | undefined): SystemAction[] =>
  SYSTEM_ACTIONS.filter((action) => isActionEnabled(action, config));

export type CommandSpec = { file: string; args: string[] };

// Virtual-key codes for Windows media keys.
const WINDOWS_KEYS: Partial<Record<SystemAction, number>> = {
  'media.play_pause': 0xb3,
  'media.next': 0xb0,
  'media.previous': 0xb1,
  'volume.mute': 0xad,
  'volume.down': 0xae,
  'volume.up': 0xaf
};

const windowsKeyScript = (keyCode: number): string =>
  `$sig='[DllImport("user32.dll")] public static extern void keybd_event(byte b, byte s, uint f, UIntPtr e);'; ` +
  `$k=Add-Type -MemberDefinition $sig -Name K -Namespace T -PassThru; ` +
  `$k::keybd_event(${keyCode},0,0,[UIntPtr]::Zero); $k::keybd_event(${keyCode},0,2,[UIntPtr]::Zero)`;

const LINUX_COMMANDS: Record<SystemAction, CommandSpec> = {
  'media.play_pause': { file: 'playerctl', args: ['play-pause'] },
  'media.next': { file: 'playerctl', args: ['next'] },
  'media.previous': { file: 'playerctl', args: ['previous'] },
  'volume.up': { file: 'pactl', args: ['set-sink-volume', '@DEFAULT_SINK@', '+5%'] },
  'volume.down': { file: 'pactl', args: ['set-sink-volume', '@DEFAULT_SINK@', '-5%'] },
  'volume.mute': { file: 'pactl', args: ['set-sink-mute', '@DEFAULT_SINK@', 'toggle'] },
  'system.lock': { file: 'loginctl', args: ['lock-session'] },
  'system.sleep': { file: 'systemctl', args: ['suspend'] }
};

const MAC_COMMANDS: Partial<Record<SystemAction, CommandSpec>> = {
  'volume.up': {
    file: 'osascript',
    args: ['-e', 'set volume output volume ((output volume of (get volume settings)) + 6)']
  },
  'volume.down': {
    file: 'osascript',
    args: ['-e', 'set volume output volume ((output volume of (get volume settings)) - 6)']
  },
  'volume.mute': {
    file: 'osascript',
    args: ['-e', 'set volume output muted (not (output muted of (get volume settings)))']
  },
  'system.lock': { file: 'pmset', args: ['displaysleepnow'] },
  'system.sleep': { file: 'pmset', args: ['sleepnow'] }
};

/** Returns the fixed command for an action on a platform, or null when unsupported there. */
export const buildCommand = (
  action: SystemAction,
  platform: NodeJS.Platform
): CommandSpec | null => {
  if (platform === 'linux') return LINUX_COMMANDS[action];
  if (platform === 'darwin') return MAC_COMMANDS[action] ?? null;
  if (platform === 'win32') {
    if (action === 'system.lock') {
      return { file: 'rundll32.exe', args: ['user32.dll,LockWorkStation'] };
    }
    if (action === 'system.sleep') {
      return { file: 'rundll32.exe', args: ['powrprof.dll,SetSuspendState', '0,1,0'] };
    }
    const keyCode = WINDOWS_KEYS[action];
    if (keyCode === undefined) return null;
    return {
      file: 'powershell.exe',
      args: [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        Buffer.from(windowsKeyScript(keyCode), 'utf16le').toString('base64')
      ]
    };
  }
  return null;
};

export type SystemActionResult =
  | { ok: true; message: string }
  | { ok: false; code: 'unsupported_platform' | 'action_failed'; message: string };

export type SystemActionDeps = {
  platform?: NodeJS.Platform;
  execFileFn?: typeof execFile;
  timeoutMs?: number;
};

export const runSystemAction = (
  action: SystemAction,
  deps: SystemActionDeps = {}
): Promise<SystemActionResult> => {
  const command = buildCommand(action, deps.platform ?? process.platform);
  if (!command) {
    return Promise.resolve({
      ok: false,
      code: 'unsupported_platform',
      message: 'This action is not supported on this PC'
    });
  }
  const run = deps.execFileFn ?? execFile;
  return new Promise((resolve) => {
    run(
      command.file,
      command.args,
      { timeout: deps.timeoutMs ?? SYSTEM_ACTION_TIMEOUT_MS, windowsHide: true },
      (error) => {
        if (error) {
          resolve({
            ok: false,
            code: 'action_failed',
            message: 'The PC could not run that action'
          });
          return;
        }
        resolve({ ok: true, message: 'Done' });
      }
    );
  });
};
