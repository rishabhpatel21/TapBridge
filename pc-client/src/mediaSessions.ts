import { execFile } from 'child_process';
import { createMediaHelper, type MediaHelper, type MediaHelperAnswer } from './mediaHelper';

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
  /** Album title, or '' when the player does not report one. */
  album: string;
  state: MediaPlayState;
  /** Seconds into the track, or null when the player does not report it. */
  positionSec: number | null;
  /** Track length in seconds, or null when unknown (streams, some browsers). */
  durationSec: number | null;
  /** Small cover image as an https URL or a data: image, or '' when there is none. */
  artwork: string;
  /**
   * Set only on a push: a short id of the cover. When `artwork` is '' and this is set, the phone
   * already holds that cover from an earlier message and keeps showing it.
   */
  artworkId?: string;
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
/** Largest seek target accepted: one day, the same as the longest track length read back. */
export const MAX_SEEK_SEC = MAX_DURATION_SEC;
const MICROSECONDS_PER_SECOND = 1_000_000;
/** Largest artwork string kept. Bigger images are dropped so the list stays small. */
export const MAX_ARTWORK_LENGTH = 200_000;
const MAX_ARTWORK_URL_LENGTH = 400;
const DATA_IMAGE_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
export const isMediaCommand = (value: unknown): value is MediaCommand =>
  typeof value === 'string' && (MEDIA_COMMANDS as readonly string[]).includes(value);

/** A seek target: a whole number of seconds from the start, never negative, at most a day. */
export const isValidSeekPosition = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_SEEK_SEC;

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
      album: clip(entry.album),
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

export type MediaCommandSpec = { file: string; args: string[]; env?: Record<string, string> };

// ---------------------------------------------------------------- macOS (Spotify and Music)

/**
 * macOS only controls the two apps that have an AppleScript dictionary: Spotify and Music.
 * Browser players have no such interface, so they are not listed there. The player id must be one
 * of the two fixed ids below; it picks an app name from this table, so no client text is ever put
 * into script text. A position goes in as an osascript argument, never inside the script.
 */
const DARWIN_PLAYERS: Readonly<Record<string, string>> = { spotify: 'Spotify', music: 'Music' };
const FIELD_SEPARATOR = '\t';

const darwinListScript = (): string[] => {
  const block = (id: string, app: string, durationExpr: string, coverLines: string[]): string[] => [
    `if application "${app}" is running then`,
    `tell application "${app}"`,
    'try',
    'set st to (player state as string)',
    'set ttl to ""',
    'set who to ""',
    'set alb to ""',
    'set pos to 0',
    'set dur to 0',
    'set cover to ""',
    'if st is not "stopped" then',
    'set ttl to name of current track',
    'set who to artist of current track',
    'set alb to album of current track',
    'set pos to round (player position)',
    `set dur to round (${durationExpr})`,
    ...coverLines,
    'end if',
    `set out to out & "${id}" & tab & "${app}" & tab & ttl & tab & who & tab & st & tab & pos & tab & dur & tab & cover & tab & alb & linefeed`,
    'end try',
    'end tell',
    'end if'
  ];
  return [
    'set out to ""',
    // Spotify reports its length in milliseconds and offers a cover URL; Music does neither.
    ...block('spotify', 'Spotify', '(duration of current track) / 1000', [
      'try',
      'set cover to artwork url of current track',
      'end try'
    ]),
    ...block('music', 'Music', 'duration of current track', []),
    'return out'
  ];
};

const DARWIN_CONTROL_VERBS: Readonly<Record<MediaCommand, string>> = {
  play_pause: 'playpause',
  play: 'play',
  pause: 'pause',
  next: 'next track',
  previous: 'previous track'
};

const asScriptArgs = (lines: string[]): string[] => lines.flatMap((line) => ['-e', line]);

/** Rows are tab separated: id, app, title, artist, state, position, duration, artwork, album. */
export const parseDarwinOutput = (output: string): MediaPlayer[] => {
  const rows: unknown[] = [];
  for (const line of output.split(/\r?\n/)) {
    const fields = line.split(FIELD_SEPARATOR);
    // A title holding a tab or line break splits into the wrong number of fields; drop that row.
    if (fields.length !== 9 || !(fields[0] in DARWIN_PLAYERS)) continue;
    const [id, app, title, artist, state, position, duration, artwork, album] = fields;
    rows.push({
      id,
      app,
      title,
      artist,
      album,
      state,
      positionSec: position,
      durationSec: duration,
      artwork
    });
  }
  return normalizePlayers(rows);
};

export const buildListCommand = (platform: NodeJS.Platform): MediaCommandSpec | null => {
  if (platform === 'linux') {
    return {
      file: 'playerctl',
      args: [
        '--all-players',
        'metadata',
        '--format',
        '{"id":"{{playerName}}","app":"{{playerName}}","title":"{{markup_escape(title)}}","artist":"{{markup_escape(artist)}}","album":"{{markup_escape(album)}}","state":"{{status}}","positionUs":"{{position}}","lengthUs":"{{mpris:length}}","art":"{{mpris:artUrl}}"}'
      ]
    };
  }
  if (platform === 'darwin') return { file: 'osascript', args: asScriptArgs(darwinListScript()) };
  return null;
};

export const buildControlCommand = (
  platform: NodeJS.Platform,
  playerId: string,
  command: MediaCommand
): MediaCommandSpec | null => {
  if (!isValidPlayerId(playerId)) return null;
  if (platform === 'linux') {
    // The id goes to playerctl as an argument, so it must not look like an option.
    if (!LINUX_PLAYER_ID_PATTERN.test(playerId)) return null;
    const verb = command === 'play_pause' ? 'play-pause' : command;
    return { file: 'playerctl', args: ['--player', playerId, verb] };
  }
  if (platform === 'darwin') {
    const app = DARWIN_PLAYERS[playerId];
    if (!Object.prototype.hasOwnProperty.call(DARWIN_PLAYERS, playerId) || !app) return null;
    return {
      file: 'osascript',
      args: asScriptArgs([
        `if application "${app}" is running then`,
        `tell application "${app}" to ${DARWIN_CONTROL_VERBS[command]}`,
        'return "ok"',
        'end if',
        'return "not_found"'
      ])
    };
  }
  return null;
};

/** Jump to `positionSec` seconds into the current track of one player. */
export const buildSeekCommand = (
  platform: NodeJS.Platform,
  playerId: string,
  positionSec: number
): MediaCommandSpec | null => {
  if (!isValidPlayerId(playerId) || !isValidSeekPosition(positionSec)) return null;
  if (platform === 'linux') {
    if (!LINUX_PLAYER_ID_PATTERN.test(playerId)) return null;
    return { file: 'playerctl', args: ['--player', playerId, 'position', String(positionSec)] };
  }
  if (platform === 'darwin') {
    if (!Object.prototype.hasOwnProperty.call(DARWIN_PLAYERS, playerId)) return null;
    const app = DARWIN_PLAYERS[playerId];
    return {
      file: 'osascript',
      args: [
        ...asScriptArgs([
          'on run argv',
          `if application "${app}" is running then`,
          `tell application "${app}" to set player position to (item 1 of argv as integer)`,
          'return "ok"',
          'end if',
          'return "not_found"',
          'end run'
        ]),
        String(positionSec)
      ]
    };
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
  /** Windows only: the long-lived PowerShell helper. Without it, Windows calls fail. */
  windowsHelper?: MediaHelper;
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

/** Windows goes through the long-lived helper; the other systems run one command per call. */
const isSupported = (platform: NodeJS.Platform): boolean =>
  platform === 'win32' || buildListCommand(platform) !== null;

/** Only a media control that owns a helper may run Windows calls; a bare call has none. */
const windowsHelperFor = (deps: MediaDeps): MediaHelper => {
  if (!deps.windowsHelper) throw new Error('No Windows media helper was given');
  return deps.windowsHelper;
};

const LIST_FAILED = {
  ok: false,
  code: 'action_failed',
  message: 'The PC could not read media players'
} as const;

export const listPlayers = async (deps: MediaDeps = {}): Promise<MediaResult<MediaPlayer[]>> => {
  const platform = deps.platform ?? process.platform;
  if (!isSupported(platform)) return UNSUPPORTED;
  if (platform === 'win32') {
    try {
      return { ok: true, value: normalizePlayers(await windowsHelperFor(deps).list()) };
    } catch (error) {
      deps.onFailure?.({ operation: 'list', detail: failureDetail(error) });
      return LIST_FAILED;
    }
  }
  const spec = buildListCommand(platform);
  if (!spec) return UNSUPPORTED;
  try {
    const output = await runCommand(spec, deps);
    const players = platform === 'linux' ? parsePlayerLines(output) : parseDarwinOutput(output);
    return { ok: true, value: players };
  } catch (error) {
    // playerctl exits non-zero when nothing is playing; that is an empty list, not a failure.
    if (platform === 'linux' && /No players found/i.test(failureDetail(error))) {
      return { ok: true, value: [] };
    }
    deps.onFailure?.({ operation: 'list', detail: failureDetail(error) });
    return LIST_FAILED;
  }
};

const PLAYER_GONE: MediaResult<never> = {
  ok: false,
  code: 'player_not_found',
  message: 'That player is no longer running'
};

type PlayerAction = 'control' | 'seek';

const actionFailed = (operation: PlayerAction): MediaResult<never> => ({
  ok: false,
  code: 'action_failed',
  message:
    operation === 'seek'
      ? 'The PC could not seek that player'
      : 'The PC could not control that player'
});

const NOT_ACCEPTED: MediaResult<never> = {
  ok: false,
  code: 'action_failed',
  message: 'That player did not accept the command'
};

/**
 * Runs one control or seek command through the Windows helper. The helper answers with a status
 * and, when the command worked, the refreshed list, so the caller does not have to ask again.
 */
const runWindowsAction = async (
  operation: PlayerAction,
  run: (helper: MediaHelper) => Promise<MediaHelperAnswer>,
  deps: MediaDeps
): Promise<MediaResult<MediaPlayer[] | null>> => {
  try {
    const answer = await run(windowsHelperFor(deps));
    if (answer.status === 'not_found') return PLAYER_GONE;
    if (answer.status !== 'ok') return NOT_ACCEPTED;
    return { ok: true, value: answer.rows ? normalizePlayers(answer.rows) : null };
  } catch (error) {
    deps.onFailure?.({ operation: 'control', detail: failureDetail(error) });
    return actionFailed(operation);
  }
};

/**
 * Runs one control or seek command and turns its output into a result. macOS prints a status
 * line; Linux prints nothing. The result has no refreshed list, so the caller asks for one.
 */
const runPlayerAction = async (
  spec: MediaCommandSpec,
  platform: NodeJS.Platform,
  operation: PlayerAction,
  deps: MediaDeps
): Promise<MediaResult<MediaPlayer[] | null>> => {
  try {
    const output = await runCommand(spec, deps);
    if (platform === 'linux') return { ok: true, value: null };
    const [status = ''] = output.trim().split(/\r?\n/);
    if (status.trim() === 'not_found') return PLAYER_GONE;
    if (status.trim() !== 'ok') return NOT_ACCEPTED;
    return { ok: true, value: null };
  } catch (error) {
    if (
      platform === 'linux' &&
      /No players found|Player .* not found/i.test(failureDetail(error))
    ) {
      return PLAYER_GONE;
    }
    deps.onFailure?.({ operation: 'control', detail: failureDetail(error) });
    return actionFailed(operation);
  }
};

/**
 * Sends one command to one player. The id is not looked up first: on Windows the helper only acts
 * on a session whose id matches exactly and answers "not_found" otherwise, on macOS the id must be
 * one of two fixed names, and on Linux it must be a plain player name.
 */
export const controlPlayer = async (
  playerId: string,
  command: MediaCommand,
  deps: MediaDeps = {}
): Promise<MediaResult<MediaPlayer[] | null>> => {
  const platform = deps.platform ?? process.platform;
  if (!isSupported(platform)) return UNSUPPORTED;
  if (!isValidPlayerId(playerId)) return PLAYER_GONE;
  if (platform === 'win32') {
    return runWindowsAction('control', (helper) => helper.control(playerId, command), deps);
  }
  const spec = buildControlCommand(platform, playerId, command);
  if (!spec) return PLAYER_GONE;
  return runPlayerAction(spec, platform, 'control', deps);
};

/** Jumps one player to `positionSec` seconds into its current track. */
export const seekPlayer = async (
  playerId: string,
  positionSec: number,
  deps: MediaDeps = {}
): Promise<MediaResult<MediaPlayer[] | null>> => {
  const platform = deps.platform ?? process.platform;
  if (!isSupported(platform)) return UNSUPPORTED;
  if (!isValidPlayerId(playerId) || !isValidSeekPosition(positionSec)) return PLAYER_GONE;
  if (platform === 'win32') {
    return runWindowsAction('seek', (helper) => helper.seek(playerId, positionSec), deps);
  }
  const spec = buildSeekCommand(platform, playerId, positionSec);
  if (!spec) return PLAYER_GONE;
  return runPlayerAction(spec, platform, 'seek', deps);
};

export type MediaControl = {
  list(): Promise<MediaResult<MediaPlayer[]>>;
  /** Resolves with the refreshed list when the command produced it, else null. */
  control(playerId: string, command: MediaCommand): Promise<MediaResult<MediaPlayer[] | null>>;
  /** Jumps to a position in seconds; resolves like `control`. */
  seek(playerId: string, positionSec: number): Promise<MediaResult<MediaPlayer[] | null>>;
  /** Ends the Windows helper process, if one is running. Safe to call more than once. */
  dispose?(): void;
};

export const createMediaControl = (deps: MediaDeps = {}): MediaControl => {
  const platform = deps.platform ?? process.platform;
  // This control owns its Windows helper, so closing the server ends the process.
  const ownHelper = platform === 'win32' && !deps.windowsHelper ? createMediaHelper() : null;
  const all: MediaDeps = ownHelper ? { ...deps, windowsHelper: ownHelper } : deps;
  return {
    list: () => listPlayers(all),
    control: (playerId, command) => controlPlayer(playerId, command, all),
    seek: (playerId, positionSec) => seekPlayer(playerId, positionSec, all),
    dispose: () => ownHelper?.dispose()
  };
};
