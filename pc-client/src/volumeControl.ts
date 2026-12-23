import { execFile } from 'child_process';

/**
 * Exact volume control for the phone's slider. The phone sends an integer 0-100 and the server
 * maps it to a hard-coded command per OS. The level is validated as an integer before it is
 * placed in any argument, and no client text ever reaches a shell.
 */
export const MIN_VOLUME_LEVEL = 0;
export const MAX_VOLUME_LEVEL = 100;
// PowerShell compiles the audio helper on every call, which can take several seconds on a cold
// start, so the limit must be generous or the first slider moves fail silently.
export const VOLUME_COMMAND_TIMEOUT_MS = 20_000;

export type VolumeReading = { level: number | null; muted: boolean | null };

export type VolumeResult =
  | { ok: true; reading: VolumeReading }
  | { ok: false; code: 'unsupported_platform' | 'action_failed'; message: string };

export const isValidVolumeLevel = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= MIN_VOLUME_LEVEL &&
  value <= MAX_VOLUME_LEVEL;

export type VolumeCommand = { file: string; args: string[] };

const WINDOWS_AUDIO_TYPES = `
using System;
using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, IntPtr pguidEventContext);
  int j();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, IntPtr pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, int activationParams, out IAudioEndpointVolume aev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
public class TapBridgeAudio {
  static IAudioEndpointVolume Endpoint() {
    var enumerator = new MMDeviceEnumeratorComObject() as IMMDeviceEnumerator;
    IMMDevice device = null;
    Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out device));
    IAudioEndpointVolume endpoint = null;
    Guid id = typeof(IAudioEndpointVolume).GUID;
    Marshal.ThrowExceptionForHR(device.Activate(ref id, 23, 0, out endpoint));
    return endpoint;
  }
  // Methods, not properties: PowerShell silently swallows exceptions thrown by a property getter,
  // which turned a failed COM call into a bogus "0%" reading.
  public static float GetVolume() {
    float v = -1;
    Marshal.ThrowExceptionForHR(Endpoint().GetMasterVolumeLevelScalar(out v));
    return v;
  }
  // The event context is an optional pointer, so it is declared as one and passed as null.
  public static void SetVolume(float value) {
    Marshal.ThrowExceptionForHR(Endpoint().SetMasterVolumeLevelScalar(value, IntPtr.Zero));
  }
  public static bool IsMuted() {
    bool m = false;
    Marshal.ThrowExceptionForHR(Endpoint().GetMute(out m));
    return m;
  }
}
`;

const WINDOWS_PRELUDE =
  "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; ";

const WINDOWS_READ_BODY =
  '"{0},{1}" -f [int][math]::Round([TapBridgeAudio]::GetVolume() * 100), [TapBridgeAudio]::IsMuted()';

const WINDOWS_COM_ERROR =
  "[Console]::Error.WriteLine('Windows audio API failed: ' + $_.Exception.Message)";

// Virtual-key codes and the size of one Windows volume key press (2%).
const VK_VOLUME_DOWN = 0xae;
const VK_VOLUME_UP = 0xaf;
const KEY_STEP_PERCENT = 2;
const KEY_STEPS_FULL_RANGE = 50;

/** What the server already knows about a PC whose audio API does not work. */
export type WindowsVolumeHints = {
  /** Level the PC was last set to, so key presses can be relative. Null when unknown. */
  knownLevel: number | null;
  /** Skip the audio API attempt, because it already failed on this PC. */
  keysOnly: boolean;
};

const NO_HINTS: WindowsVolumeHints = { knownLevel: null, keysOnly: false };
const KEY_SLEEP_MS = 8;

// Fallback that uses the same media-key mechanism as the phone's volume up/down buttons. With a
// known starting level it only presses the difference, so the volume never jumps to 0; with an
// unknown one it first drives the volume to 0. Exact to the nearest 2%.
const windowsKeysScript = (level: number, knownLevel: number | null): string => {
  const press = (vk: number): string =>
    `$k::keybd_event(${vk},0,0,[UIntPtr]::Zero); $k::keybd_event(${vk},0,2,[UIntPtr]::Zero); Start-Sleep -Milliseconds ${KEY_SLEEP_MS}`;
  const target = Math.round(level / KEY_STEP_PERCENT);
  const loop = (vk: number, count: number): string =>
    count > 0 ? `for($i=0;$i -lt ${count};$i++){ ${press(vk)} }; ` : '';
  let presses: string;
  if (knownLevel === null) {
    presses = loop(VK_VOLUME_DOWN, KEY_STEPS_FULL_RANGE) + loop(VK_VOLUME_UP, target);
  } else {
    const delta = target - Math.round(knownLevel / KEY_STEP_PERCENT);
    presses = delta >= 0 ? loop(VK_VOLUME_UP, delta) : loop(VK_VOLUME_DOWN, -delta);
  }
  return (
    `$sig='[DllImport("user32.dll")] public static extern void keybd_event(byte b, byte s, uint f, UIntPtr e);'; ` +
    `$k=Add-Type -MemberDefinition $sig -Name K -Namespace T -PassThru; ${presses}`
  );
};

const windowsCommand = (script: string): VolumeCommand => ({
  file: 'powershell.exe',
  args: [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64')
  ]
});

/** Set through the audio API; if that fails, fall back to media keys and say why on stderr. */
const windowsSetScript = (level: number, hints: WindowsVolumeHints): string =>
  hints.keysOnly
    ? `${WINDOWS_PRELUDE}${windowsKeysScript(level, hints.knownLevel)}; "${level},"`
    : `${WINDOWS_PRELUDE}try { Add-Type -TypeDefinition @'${WINDOWS_AUDIO_TYPES}'@; ` +
      `[TapBridgeAudio]::SetVolume(${level} / 100); ${WINDOWS_READ_BODY} } ` +
      `catch { ${WINDOWS_COM_ERROR}; ${windowsKeysScript(level, hints.knownLevel)}; "${level}," }`;

const windowsReadScript = (): string =>
  `${WINDOWS_PRELUDE}try { Add-Type -TypeDefinition @'${WINDOWS_AUDIO_TYPES}'@; ${WINDOWS_READ_BODY} } ` +
  `catch { ${WINDOWS_COM_ERROR}; exit 1 }`;

const MAC_READ_SCRIPT =
  '(output volume of (get volume settings) as text) & "," & (output muted of (get volume settings) as text)';

/** Command that sets the output volume to `level` (a validated integer), or null if unsupported. */
export const buildSetVolumeCommand = (
  level: number,
  platform: NodeJS.Platform,
  windowsHints: WindowsVolumeHints = NO_HINTS
): VolumeCommand | null => {
  if (!isValidVolumeLevel(level)) return null;
  if (platform === 'linux') {
    return { file: 'pactl', args: ['set-sink-volume', '@DEFAULT_SINK@', `${level}%`] };
  }
  if (platform === 'darwin') {
    return { file: 'osascript', args: ['-e', `set volume output volume ${level}`] };
  }
  if (platform === 'win32') {
    // Set and read back in one PowerShell run: each run compiles the helper, which is slow.
    return windowsCommand(windowsSetScript(level, windowsHints));
  }
  return null;
};

/** Commands whose combined output describes the current level and mute state. */
export const buildReadVolumeCommands = (platform: NodeJS.Platform): VolumeCommand[] | null => {
  if (platform === 'linux') {
    return [
      { file: 'pactl', args: ['get-sink-volume', '@DEFAULT_SINK@'] },
      { file: 'pactl', args: ['get-sink-mute', '@DEFAULT_SINK@'] }
    ];
  }
  if (platform === 'darwin') {
    return [{ file: 'osascript', args: ['-e', MAC_READ_SCRIPT] }];
  }
  if (platform === 'win32') {
    return [windowsCommand(windowsReadScript())];
  }
  return null;
};

const clampLevel = (value: number): number | null =>
  Number.isFinite(value)
    ? Math.min(MAX_VOLUME_LEVEL, Math.max(MIN_VOLUME_LEVEL, Math.round(value)))
    : null;

const parseBoolean = (text: string): boolean | null => {
  const value = text.trim().toLowerCase();
  if (value === 'true' || value === 'yes') return true;
  if (value === 'false' || value === 'no') return false;
  return null;
};

/** Parses "60,false" style output (macOS and Windows). */
export const parseCsvReading = (output: string): VolumeReading => {
  const [levelText = '', mutedText = ''] = output.trim().split(',');
  const level = /^\s*\d+(\.\d+)?\s*$/.test(levelText) ? clampLevel(Number(levelText)) : null;
  return { level, muted: parseBoolean(mutedText) };
};

/** Parses `pactl get-sink-volume` and `pactl get-sink-mute` output (Linux). */
export const parsePactlReading = (volumeOutput: string, muteOutput: string): VolumeReading => {
  const percent = /(\d+)%/.exec(volumeOutput);
  const muted = /Mute:\s*(yes|no)/i.exec(muteOutput);
  return {
    level: percent ? clampLevel(Number(percent[1])) : null,
    muted: muted ? parseBoolean(muted[1]) : null
  };
};

export const parseReading = (platform: NodeJS.Platform, outputs: string[]): VolumeReading => {
  if (platform === 'linux') return parsePactlReading(outputs[0] ?? '', outputs[1] ?? '');
  return parseCsvReading(outputs[0] ?? '');
};

export type VolumeFailure = {
  operation: 'get' | 'set';
  file: string;
  timedOut: boolean;
  exitCode: string | number | null;
  detail: string;
};

/**
 * PowerShell reports errors and progress on stderr as CLIXML when run with -EncodedCommand.
 * Returns just the readable error text, so the log shows the real cause.
 */
export const cleanPowerShellStderr = (stderr: string): string => {
  if (!stderr.startsWith('#< CLIXML')) return stderr.trim();
  const decode = (text: string): string =>
    text
      .replace(/_x([0-9A-Fa-f]{4})_/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  const errors = [...stderr.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)].map((m) => decode(m[1]));
  // eslint-disable-next-line no-control-regex
  return errors
    .join('')
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

export type VolumeDeps = {
  platform?: NodeJS.Platform;
  execFileFn?: typeof execFile;
  timeoutMs?: number;
  /** Called with why a volume command failed, so the PC log can show the real cause. */
  onFailure?: (failure: VolumeFailure) => void;
  /** Called with stderr text from a command that still succeeded (for example a fallback path). */
  onNote?: (note: string) => void;
  /** Windows only: what is already known about this PC's audio API (see WindowsVolumeHints). */
  windowsHints?: () => WindowsVolumeHints;
};

const MAX_DETAIL_LENGTH = 300;

const describeFailure = (
  operation: 'get' | 'set',
  command: VolumeCommand,
  error: unknown
): VolumeFailure => {
  const err = error as {
    killed?: boolean;
    signal?: string;
    code?: string | number;
    stderr?: unknown;
    message?: string;
  };
  const stderr = typeof err.stderr === 'string' ? err.stderr.trim() : '';
  return {
    operation,
    file: command.file,
    timedOut: err.killed === true || err.signal === 'SIGTERM',
    exitCode: err.code ?? null,
    detail: (cleanPowerShellStderr(stderr) || err.message || 'unknown error').slice(
      0,
      MAX_DETAIL_LENGTH
    )
  };
};

const runForOutput = (command: VolumeCommand, deps: VolumeDeps): Promise<string> => {
  const run = deps.execFileFn ?? execFile;
  return new Promise((resolve, reject) => {
    run(
      command.file,
      command.args,
      { timeout: deps.timeoutMs ?? VOLUME_COMMAND_TIMEOUT_MS, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          reject(Object.assign(error, { stderr: String(stderr ?? '') }));
          return;
        }
        const note = cleanPowerShellStderr(String(stderr ?? ''));
        if (note) deps.onNote?.(note.slice(0, MAX_DETAIL_LENGTH));
        resolve(String(stdout));
      }
    );
  });
};

const UNSUPPORTED: VolumeResult = {
  ok: false,
  code: 'unsupported_platform',
  message: 'Volume control is not supported on this PC'
};
const FAILED: VolumeResult = {
  ok: false,
  code: 'action_failed',
  message: 'The PC could not change the volume'
};

export const readVolume = async (deps: VolumeDeps = {}): Promise<VolumeResult> => {
  const platform = deps.platform ?? process.platform;
  const commands = buildReadVolumeCommands(platform);
  if (!commands) return UNSUPPORTED;
  try {
    const outputs: string[] = [];
    for (const command of commands) {
      try {
        outputs.push(await runForOutput(command, deps));
      } catch (error) {
        deps.onFailure?.(describeFailure('get', command, error));
        throw error;
      }
    }
    return { ok: true, reading: parseReading(platform, outputs) };
  } catch {
    return FAILED;
  }
};

export const setVolume = async (level: number, deps: VolumeDeps = {}): Promise<VolumeResult> => {
  const platform = deps.platform ?? process.platform;
  const command = buildSetVolumeCommand(level, platform, deps.windowsHints?.() ?? NO_HINTS);
  if (!command) return UNSUPPORTED;
  let output: string;
  try {
    output = await runForOutput(command, deps);
  } catch (error) {
    deps.onFailure?.(describeFailure('set', command, error));
    return FAILED;
  }
  // The Windows command already printed the new level; other platforms need a second read.
  if (platform === 'win32') return { ok: true, reading: parseCsvReading(output) };
  return readVolume(deps);
};

/**
 * Serialises volume changes. While one change is running, newer requests collapse into a single
 * pending one, so dragging the slider cannot queue up dozens of OS commands.
 */
export class VolumeController {
  private running: Promise<VolumeResult> | null = null;
  private pending: {
    level: number;
    promise: Promise<VolumeResult>;
    resolve: (r: VolumeResult) => void;
  } | null = null;

  private readonly platform: NodeJS.Platform;
  private readonly deps: VolumeDeps;
  private knownLevel: number | null = null;
  private keysOnly = false;

  constructor(deps: VolumeDeps = {}) {
    this.platform = deps.platform ?? process.platform;
    this.deps = {
      ...deps,
      windowsHints: () => ({ knownLevel: this.knownLevel, keysOnly: this.keysOnly })
    };
  }

  /**
   * On Windows the audio API can be unavailable. The phone then gets the last level we set
   * instead of an error banner, and we stop starting PowerShell just to read it.
   */
  async get(): Promise<VolumeResult> {
    if (this.platform !== 'win32') return readVolume(this.deps);
    const fallback: VolumeResult = {
      ok: true,
      reading: { level: this.knownLevel, muted: null }
    };
    if (this.keysOnly) return fallback;
    const result = await readVolume(this.deps);
    if (result.ok) {
      this.knownLevel = result.reading.level;
      return result;
    }
    return fallback;
  }

  private async setAndRemember(level: number): Promise<VolumeResult> {
    const result = await setVolume(level, this.deps);
    if (result.ok && this.platform === 'win32') {
      // The audio API reports mute state; the key fallback cannot, so null means it was used.
      if (result.reading.muted === null) this.keysOnly = true;
      this.knownLevel = result.reading.level;
    }
    return result;
  }

  set(level: number): Promise<VolumeResult> {
    if (!this.running) {
      const current = this.setAndRemember(level).finally(() => {
        this.running = null;
        this.flushPending();
      });
      this.running = current;
      return current;
    }
    if (!this.pending) {
      let resolve!: (result: VolumeResult) => void;
      const promise = new Promise<VolumeResult>((res) => {
        resolve = res;
      });
      this.pending = { level, promise, resolve };
    } else {
      this.pending.level = level;
    }
    return this.pending.promise;
  }

  private flushPending(): void {
    const next = this.pending;
    this.pending = null;
    if (!next) return;
    void this.set(next.level).then(next.resolve);
  }
}
