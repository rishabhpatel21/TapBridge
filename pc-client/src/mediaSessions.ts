import { execFile } from 'child_process';

/**
 * Per-player media control. Lists what is playing on the PC (Spotify, a browser tab on YouTube,
 * and so on) and lets the phone pause, skip or resume one specific player. The phone only ever
 * sends a player id and one of a fixed set of commands; the id is checked against the live list
 * and handed to the OS command as an argument or environment variable, never as script text.
 */
export const MEDIA_COMMANDS = ['play_pause', 'play', 'pause', 'next', 'previous'] as const;
export type MediaCommand = (typeof MEDIA_COMMANDS)[number];

export type MediaPlayState = 'playing' | 'paused' | 'stopped' | 'unknown';

export type MediaPlayer = {
  id: string;
  /** Friendly app name, such as "Spotify" or "Chrome". */
  app: string;
  title: string;
  artist: string;
  state: MediaPlayState;
  /** Seconds into the track, or null when the player does not report it. */
  positionSec: number | null;
  /** Track length in seconds, or null when unknown (streams, some browsers). */
  durationSec: number | null;
  /** Small cover image as an https URL or a data: image, or '' when there is none. */
  artwork: string;
};

export type MediaResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      code: 'unsupported_platform' | 'action_failed' | 'player_not_found';
      message: string;
    };

export const MEDIA_COMMAND_TIMEOUT_MS = 15_000;
export const MAX_PLAYERS = 12;
const MAX_TEXT_LENGTH = 120;
const MAX_ID_LENGTH = 200;
const LINUX_PLAYER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;
const MAX_DURATION_SEC = 24 * 60 * 60;
const MICROSECONDS_PER_SECOND = 1_000_000;
/** Largest artwork string kept. Bigger images are dropped so the list stays small. */
export const MAX_ARTWORK_LENGTH = 200_000;
const MAX_ARTWORK_URL_LENGTH = 400;
const DATA_IMAGE_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
/** Env var that carries the chosen player id into the Windows script. */
export const PLAYER_ID_ENV = 'TAPBRIDGE_PLAYER_ID';
export const COMMAND_ENV = 'TAPBRIDGE_MEDIA_COMMAND';

export const isMediaCommand = (value: unknown): value is MediaCommand =>
  typeof value === 'string' && (MEDIA_COMMANDS as readonly string[]).includes(value);

export const isValidPlayerId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;

const clip = (value: unknown): string =>
  (typeof value === 'string' ? value : '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_LENGTH);

/** "Spotify.exe" -> "Spotify"; "org.mpris.MediaPlayer2.spotify" -> "Spotify"; packaged ids too. */
export const friendlyAppName = (id: string): string => {
  const last = id.split(/[!\\/]/).pop() ?? id;
  const base =
    last
      .replace(/\.exe$/i, '')
      .split('.')
      .pop() ?? last;
  const cleaned = base.replace(/[_-]+/g, ' ').trim();
  if (!cleaned) return 'Player';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
};

const toNumber = (value: unknown): number => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
};

const toSeconds = (seconds: unknown, micros: unknown): number | null => {
  const direct = toNumber(seconds);
  const raw = Number.isFinite(direct) ? direct : toNumber(micros) / MICROSECONDS_PER_SECOND;
  if (!Number.isFinite(raw) || raw < 0 || raw > MAX_DURATION_SEC) return null;
  return Math.round(raw);
};

/** Keeps only an https URL or a small base64 image; anything else (file:, http:, script) is dropped. */
export const cleanArtwork = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (DATA_IMAGE_PATTERN.test(text) && text.length <= MAX_ARTWORK_LENGTH) return text;
  if (text.length > MAX_ARTWORK_URL_LENGTH || !/^https:\/\/[^\s"'<>]+$/.test(text)) return '';
  return text;
};

const toState = (value: unknown): MediaPlayState => {
  const text = typeof value === 'string' ? value.toLowerCase() : '';
  if (text === 'playing') return 'playing';
  if (text === 'paused') return 'paused';
  if (text === 'stopped' || text === 'closed') return 'stopped';
  return 'unknown';
};

/** Turns the raw rows from the OS command into safe, bounded players. Bad rows are dropped. */
export const normalizePlayers = (rows: unknown): MediaPlayer[] => {
  if (!Array.isArray(rows)) return [];
  const seen = new Set<string>();
  const players: MediaPlayer[] = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) continue;
    const entry = row as Record<string, unknown>;
    if (!isValidPlayerId(entry.id) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    players.push({
      id: entry.id,
      app: clip(entry.app) || friendlyAppName(entry.id),
      title: clip(entry.title),
      artist: clip(entry.artist),
      state: toState(entry.state),
      positionSec: toSeconds(entry.positionSec, entry.positionUs),
      durationSec: toSeconds(entry.durationSec, entry.lengthUs),
      artwork: cleanArtwork(entry.artwork ?? entry.art)
    });
    if (players.length >= MAX_PLAYERS) break;
  }
  return players;
};

/** Parses command output that is either a JSON array or a single JSON object. */
export const parsePlayersJson = (output: string): MediaPlayer[] => {
  const text = output.trim();
  if (!text) return [];
  try {
    const data: unknown = JSON.parse(text);
    return normalizePlayers(Array.isArray(data) ? data : [data]);
  } catch {
    return [];
  }
};

/** The player the phone should treat as "current": the first one playing, else the first. */
export const pickCurrentPlayer = (players: readonly MediaPlayer[]): MediaPlayer | null =>
  players.find((player) => player.state === 'playing') ?? players[0] ?? null;

// ---------------------------------------------------------------- Windows (SMTC)

const WINDOWS_PRELUDE = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Wait-Op($op, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $task.Wait(-1) | Out-Null
  $task.Result
}
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime]
$manager = Wait-Op ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
`;

/** Largest cover image read from a session, in bytes. Base64 adds a third on top. */
const WINDOWS_MAX_ARTWORK_BYTES = 150_000;

const WINDOWS_LIST_BODY = `
$rows = @()
foreach ($s in $manager.GetSessions()) {
  $props = Wait-Op ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  $state = $s.GetPlaybackInfo().PlaybackStatus.ToString()
  $pos = $null
  $dur = $null
  try {
    $t = $s.GetTimelineProperties()
    $dur = [math]::Round(($t.EndTime - $t.StartTime).TotalSeconds, 1)
    $pos = [math]::Round(($t.Position - $t.StartTime).TotalSeconds, 1)
    if ($state -eq 'Playing') {
      $pos += [math]::Round(([DateTimeOffset]::UtcNow - $t.LastUpdatedTime).TotalSeconds, 1)
    }
    if ($dur -gt 0 -and $pos -gt $dur) { $pos = $dur }
    if ($pos -lt 0) { $pos = 0 }
  } catch { $pos = $null; $dur = $null }
  $art = ''
  try {
    if ($null -ne $props.Thumbnail) {
      $stream = Wait-Op ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
      if ($stream.Size -gt 0 -and $stream.Size -le ${WINDOWS_MAX_ARTWORK_BYTES}) {
        $reader = New-Object Windows.Storage.Streams.DataReader($stream)
        [void](Wait-Op ($reader.LoadAsync([uint32]$stream.Size)) ([uint32]))
        $bytes = New-Object byte[] ([int]$stream.Size)
        $reader.ReadBytes($bytes)
        $mime = $stream.ContentType
        if ($mime -notmatch '^image/(png|jpeg|webp)$') { $mime = 'image/jpeg' }
        $art = 'data:' + $mime + ';base64,' + [Convert]::ToBase64String($bytes)
      }
    }
  } catch { $art = '' }
  $rows += [pscustomobject]@{
    id = $s.SourceAppUserModelId
    app = ''
    title = $props.Title
    artist = $props.Artist
    state = $state
    positionSec = $pos
    durationSec = $dur
    artwork = $art
  }
}
ConvertTo-Json -InputObject @($rows) -Compress
`;

const WINDOWS_CONTROL_BODY = `
$wanted = $env:${PLAYER_ID_ENV}
$command = $env:${COMMAND_ENV}
$target = $null
foreach ($s in $manager.GetSessions()) { if ($s.SourceAppUserModelId -ceq $wanted) { $target = $s } }
if ($null -eq $target) { Write-Output 'not_found'; exit 0 }
$ok = switch ($command) {
  'play_pause' { Wait-Op ($target.TryTogglePlayPauseAsync()) ([bool]) }
  'play' { Wait-Op ($target.TryPlayAsync()) ([bool]) }
  'pause' { Wait-Op ($target.TryPauseAsync()) ([bool]) }
  'next' { Wait-Op ($target.TrySkipNextAsync()) ([bool]) }
  'previous' { Wait-Op ($target.TrySkipPreviousAsync()) ([bool]) }
}
if ($ok) { Write-Output 'ok' } else { Write-Output 'failed' }
`;

/** Pause before listing so the player has time to report its new state. */
const WINDOWS_SETTLE_MS = 300;

/**
 * Control one player, then print its status line followed by the refreshed list as JSON. This is
 * one PowerShell start instead of three (check, control, list), which is most of the delay the
 * phone shows between a tap and the button changing.
 */
const WINDOWS_CONTROL_AND_LIST_BODY = `${WINDOWS_CONTROL_BODY}
Start-Sleep -Milliseconds ${WINDOWS_SETTLE_MS}
${WINDOWS_LIST_BODY}`;

export type MediaCommandSpec = { file: string; args: string[]; env?: Record<string, string> };

const encodedPowershell = (body: string, env?: Record<string, string>): MediaCommandSpec => ({
  file: 'powershell.exe',
  args: [
    '-NoProfile',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    Buffer.from(WINDOWS_PRELUDE + body, 'utf16le').toString('base64')
  ],
  env
});

export const buildListCommand = (platform: NodeJS.Platform): MediaCommandSpec | null => {
  if (platform === 'win32') return encodedPowershell(WINDOWS_LIST_BODY);
  if (platform === 'linux') {
    return {
      file: 'playerctl',
      args: [
        '--all-players',
        'metadata',
        '--format',
        '{"id":"{{playerName}}","app":"{{playerName}}","title":"{{markup_escape(title)}}","artist":"{{markup_escape(artist)}}","state":"{{status}}","positionUs":"{{position}}","lengthUs":"{{mpris:length}}","art":"{{mpris:artUrl}}"}'
      ]
    };
  }
  return null;
};

export const buildControlCommand = (
  platform: NodeJS.Platform,
  playerId: string,
  command: MediaCommand
): MediaCommandSpec | null => {
  if (!isValidPlayerId(playerId)) return null;
  if (platform === 'win32') {
    return encodedPowershell(WINDOWS_CONTROL_AND_LIST_BODY, {
      [PLAYER_ID_ENV]: playerId,
      [COMMAND_ENV]: command
    });
  }
  if (platform === 'linux') {
    // The id goes to playerctl as an argument, so it must not look like an option.
    if (!LINUX_PLAYER_ID_PATTERN.test(playerId)) return null;
    const verb = command === 'play_pause' ? 'play-pause' : command;
    return { file: 'playerctl', args: ['--player', playerId, verb] };
  }
  return null;
};

/** playerctl prints one JSON object per line, one per player. */
export const parsePlayerLines = (output: string): MediaPlayer[] => {
  const rows: unknown[] = [];
  for (const line of output.split('\n')) {
    const text = line.trim();
    if (!text) continue;
    try {
      rows.push(JSON.parse(text));
    } catch {
      // Skip lines that are not JSON (for example a title containing a quote).
    }
  }
  return normalizePlayers(rows);
};

// ---------------------------------------------------------------- Runner

export type MediaDeps = {
  platform?: NodeJS.Platform;
  execFileFn?: typeof execFile;
  timeoutMs?: number;
  onFailure?: (info: { operation: 'list' | 'control'; detail: string }) => void;
};

const UNSUPPORTED = {
  ok: false,
  code: 'unsupported_platform',
  message: 'Per-app media control is not supported on this PC'
} as const;

const runCommand = (spec: MediaCommandSpec, deps: MediaDeps): Promise<string> => {
  const run = deps.execFileFn ?? execFile;
  return new Promise((resolve, reject) => {
    run(
      spec.file,
      spec.args,
      {
        timeout: deps.timeoutMs ?? MEDIA_COMMAND_TIMEOUT_MS,
        windowsHide: true,
        env: spec.env ? { ...process.env, ...spec.env } : process.env
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(Object.assign(error, { stderr: String(stderr ?? '') }));
          return;
        }
        resolve(String(stdout));
      }
    );
  });
};

const failureDetail = (error: unknown): string => {
  const err = error as { message?: string; stderr?: string };
  return (err.stderr?.trim() || err.message || 'unknown error').slice(0, 300);
};

export const listPlayers = async (deps: MediaDeps = {}): Promise<MediaResult<MediaPlayer[]>> => {
  const platform = deps.platform ?? process.platform;
  const spec = buildListCommand(platform);
  if (!spec) return UNSUPPORTED;
  try {
    const output = await runCommand(spec, deps);
    const players = platform === 'linux' ? parsePlayerLines(output) : parsePlayersJson(output);
    return { ok: true, value: players };
  } catch (error) {
    // playerctl exits non-zero when nothing is playing; that is an empty list, not a failure.
    if (platform === 'linux' && /No players found/i.test(failureDetail(error))) {
      return { ok: true, value: [] };
    }
    deps.onFailure?.({ operation: 'list', detail: failureDetail(error) });
    return { ok: false, code: 'action_failed', message: 'The PC could not read media players' };
  }
};

const PLAYER_GONE: MediaResult<never> = {
  ok: false,
  code: 'player_not_found',
  message: 'That player is no longer running'
};

/**
 * Sends one command to one player. The id is not looked up first: on Windows the script only acts
 * on a session whose id matches exactly and answers "not_found" otherwise, and on Linux the id
 * must be a plain player name. The result carries the refreshed player list when the command
 * already produced it (Windows), so the caller does not have to start another process.
 */
export const controlPlayer = async (
  playerId: string,
  command: MediaCommand,
  deps: MediaDeps = {}
): Promise<MediaResult<MediaPlayer[] | null>> => {
  const platform = deps.platform ?? process.platform;
  if (!buildListCommand(platform)) return UNSUPPORTED;
  const spec = buildControlCommand(platform, playerId, command);
  if (!spec) return PLAYER_GONE;
  try {
    const output = await runCommand(spec, deps);
    if (platform !== 'win32') return { ok: true, value: null };
    const [status = '', ...rest] = output.trim().split(/\r?\n/);
    if (status.trim() === 'not_found') return PLAYER_GONE;
    if (status.trim() !== 'ok') {
      return {
        ok: false,
        code: 'action_failed',
        message: 'That player did not accept the command'
      };
    }
    return { ok: true, value: parsePlayersJson(rest.join('\n')) };
  } catch (error) {
    if (
      platform === 'linux' &&
      /No players found|Player .* not found/i.test(failureDetail(error))
    ) {
      return PLAYER_GONE;
    }
    deps.onFailure?.({ operation: 'control', detail: failureDetail(error) });
    return { ok: false, code: 'action_failed', message: 'The PC could not control that player' };
  }
};

export type MediaControl = {
  list(): Promise<MediaResult<MediaPlayer[]>>;
  /** Resolves with the refreshed list when the command produced it, else null. */
  control(playerId: string, command: MediaCommand): Promise<MediaResult<MediaPlayer[] | null>>;
};

export const createMediaControl = (deps: MediaDeps = {}): MediaControl => ({
  list: () => listPlayers(deps),
  control: (playerId, command) => controlPlayer(playerId, command, deps)
});
