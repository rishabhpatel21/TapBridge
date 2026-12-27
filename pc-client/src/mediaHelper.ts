import {
  LineHelperError,
  type LineHelperCommand,
  createLineHelper,
  type LineHelper,
  type LineHelperSpawn
} from './powershellLineHelper';
import type { MediaCommand } from './mediaSessions';

/**
 * The Windows side of per-player media control: one long-lived PowerShell process that holds the
 * system media session manager and answers list, control and seek requests. Starting PowerShell
 * and loading the media API takes about 300 ms, which a phone tap should not pay every time.
 *
 * What a request may contain is fixed. The phone's player id and command only ever travel as
 * values in a JSON line that the script reads with ConvertFrom-Json. They are never part of the
 * script text, and the script matches the command in a fixed switch and the id with -ceq.
 */

/** A player that does not answer within this time is left out (list) or fails (control). */
const SCRIPT_WAIT_LIMIT_MS = 2_000;
/** Windows timeline positions are in 100-nanosecond ticks. */
const TICKS_PER_SECOND = 10_000_000;
/** Largest cover image read from a session, in bytes. Base64 adds a third on top. */
const MAX_ARTWORK_BYTES = 150_000;
/** After a command, look for the player's new state this often... */
const SETTLE_POLL_MS = 30;
/** ...then wait this much longer so the player is done updating... */
const SETTLE_EXTRA_MS = 60;
/** ...but never wait longer than this in total. */
const SETTLE_MAX_MS = 300;
/** One status read while settling may take this long at most. */
const SETTLE_READ_LIMIT_MS = 100;

/** The helper ends this long after the last call; the phone polls every 3 s while it is in use. */
export const MEDIA_HELPER_IDLE_MS = 30_000;
/** One call may take this long, from the request to its answer. */
export const MEDIA_HELPER_CALL_TIMEOUT_MS = 15_000;
/** Twelve players with a cover each are about 2.5 MB of JSON. */
const MAX_LINE_BYTES = 4 * 1024 * 1024;

export const MEDIA_HELPER_SCRIPT = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Wait-Op($op, $type, $limitMs = ${SCRIPT_WAIT_LIMIT_MS}) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait($limitMs)) { throw 'The player did not answer in time' }
  $task.Result
}
[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime]
$propsType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$manager = Wait-Op ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
function Send-Line($o) { [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 4 -InputObject $o)); [Console]::Out.Flush() }

function Read-Players {
  $rows = New-Object System.Collections.ArrayList
  foreach ($s in $manager.GetSessions()) {
    try {
      $props = Wait-Op ($s.TryGetMediaPropertiesAsync()) $propsType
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
          if ($stream.Size -gt 0 -and $stream.Size -le ${MAX_ARTWORK_BYTES}) {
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
      [void]$rows.Add([pscustomobject]@{
        id = $s.SourceAppUserModelId
        app = ''
        title = $props.Title
        artist = $props.Artist
        album = $props.AlbumTitle
        state = $state
        positionSec = $pos
        durationSec = $dur
        artwork = $art
      })
    } catch { }
  }
  ,$rows.ToArray()
}

function Find-Session($wanted) {
  if ([string]::IsNullOrEmpty($wanted)) { return $null }
  $found = $null
  foreach ($s in $manager.GetSessions()) { if ($s.SourceAppUserModelId -ceq $wanted) { $found = $s } }
  $found
}

function Get-Key($s, $mode, $limitMs = ${SETTLE_READ_LIMIT_MS}) {
  try {
    if ($mode -eq 'state') { return $s.GetPlaybackInfo().PlaybackStatus.ToString() }
    if ($mode -eq 'title') { return [string](Wait-Op ($s.TryGetMediaPropertiesAsync()) $propsType $limitMs).Title }
    return [string]$s.GetTimelineProperties().Position.Ticks
  } catch { return $null }
}

# Settled: the one value that tells this command's result has changed to a final value. A state that
# is still Changing or Opened is on its way somewhere, and a value that cannot be read is no news.
function Test-Settled($key, $before, $mode) {
  if ($null -eq $key -or $key -eq $before) { return $false }
  if ($mode -eq 'state' -and ($key -eq 'Changing' -or $key -eq 'Opened')) { return $false }
  $true
}

function Wait-Settled($s, $before, $mode) {
  $clock = [System.Diagnostics.Stopwatch]::StartNew()
  while ($clock.ElapsedMilliseconds -lt ${SETTLE_MAX_MS}) {
    $left = ${SETTLE_MAX_MS} - $clock.ElapsedMilliseconds
    Start-Sleep -Milliseconds ([math]::Min(${SETTLE_POLL_MS}, $left))
    $readLimit = [math]::Max(10, [math]::Min(${SETTLE_READ_LIMIT_MS}, ${SETTLE_MAX_MS} - $clock.ElapsedMilliseconds))
    if (Test-Settled (Get-Key $s $mode $readLimit) $before $mode) {
      $more = [math]::Min(${SETTLE_EXTRA_MS}, ${SETTLE_MAX_MS} - $clock.ElapsedMilliseconds)
      if ($more -gt 0) { Start-Sleep -Milliseconds $more }
      return
    }
  }
}

function Invoke-Control($req) {
  $target = Find-Session ([string]$req.playerId)
  if ($null -eq $target) { return 'not_found' }
  $command = [string]$req.command
  # Next and previous show up as a new title; play and pause as a new state.
  $mode = if ($command -eq 'next' -or $command -eq 'previous') { 'title' } else { 'state' }
  $before = Get-Key $target $mode
  $ok = switch ($command) {
    'play_pause' { Wait-Op ($target.TryTogglePlayPauseAsync()) ([bool]) }
    'play' { Wait-Op ($target.TryPlayAsync()) ([bool]) }
    'pause' { Wait-Op ($target.TryPauseAsync()) ([bool]) }
    'next' { Wait-Op ($target.TrySkipNextAsync()) ([bool]) }
    'previous' { Wait-Op ($target.TrySkipPreviousAsync()) ([bool]) }
    default { $false }
  }
  if (-not $ok) { return 'failed' }
  Wait-Settled $target $before $mode
  'ok'
}

function Invoke-Seek($req) {
  $target = Find-Session ([string]$req.playerId)
  if ($null -eq $target) { return 'not_found' }
  $ticks = [long]([double]$req.seconds * ${TICKS_PER_SECOND})
  $before = Get-Key $target 'position'
  $ok = Wait-Op ($target.TryChangePlaybackPositionAsync($ticks)) ([bool])
  if (-not $ok) { return 'failed' }
  Wait-Settled $target $before 'position'
  'ok'
}

Send-Line @{ ready = $true }
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $id = 0
  try {
    $req = ConvertFrom-Json -InputObject $line
    $id = [int]$req.id
    $cmd = [string]$req.cmd
    if ($cmd -eq 'list') {
      Send-Line ([pscustomobject]@{ id = $id; status = 'ok'; players = (Read-Players) })
    } elseif ($cmd -eq 'control' -or $cmd -eq 'seek') {
      $status = if ($cmd -eq 'seek') { Invoke-Seek $req } else { Invoke-Control $req }
      if ($status -ne 'ok') {
        Send-Line ([pscustomobject]@{ id = $id; status = $status })
      } else {
        # The command has run. If the refreshed list fails, say so and let the server list again.
        $players = $null
        try { $players = Read-Players } catch { }
        Send-Line ([pscustomobject]@{ id = $id; status = 'ok'; players = $players })
      }
    } else {
      Send-Line ([pscustomobject]@{ id = $id; status = 'failed' })
    }
  } catch { Send-Line ([pscustomobject]@{ id = $id; status = 'failed' }) }
}
`;

/** The fixed command line. Nothing from a phone is part of it, and no environment is added. */
export const buildMediaHelperCommand = (): LineHelperCommand => ({
  file: 'powershell.exe',
  args: [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-EncodedCommand',
    Buffer.from(MEDIA_HELPER_SCRIPT, 'utf16le').toString('base64')
  ],
  env: {}
});

export type MediaHelperStatus = 'ok' | 'not_found' | 'failed';

export type MediaHelperAnswer = {
  status: MediaHelperStatus;
  /** Raw player rows after a successful command; null when none came with it. */
  rows: unknown[] | null;
};

export type MediaHelper = {
  /** Raw player rows. Throws when the helper cannot answer, even after one retry. */
  list(): Promise<unknown[]>;
  /** A control or seek is never sent twice: it may already have happened before a crash. */
  control(playerId: string, command: MediaCommand): Promise<MediaHelperAnswer>;
  seek(playerId: string, seconds: number): Promise<MediaHelperAnswer>;
  /** Ends the helper now and refuses later calls. */
  dispose(): void;
};

export type MediaHelperDeps = {
  spawnFn?: LineHelperSpawn;
  idleMs?: number;
  callTimeoutMs?: number;
  maxLineBytes?: number;
};

const STATUSES: readonly string[] = ['ok', 'not_found', 'failed'];

const toAnswer = (answer: Record<string, unknown>): MediaHelperAnswer => ({
  status: STATUSES.includes(answer.status as string)
    ? (answer.status as MediaHelperStatus)
    : 'failed',
  rows: Array.isArray(answer.players) ? answer.players : null
});

/**
 * Starts the helper on the first call and ends it after `idleMs` without a call, when disposed,
 * or when it crashes, times out or answers badly. The next call then starts a new one. A list is
 * read-only, so it may be repeated once on a new helper. A control or seek is repeated only when
 * the failed attempt never reached the helper.
 */
export const createMediaHelper = (deps: MediaHelperDeps = {}): MediaHelper => {
  const idleMs = deps.idleMs ?? MEDIA_HELPER_IDLE_MS;
  const callTimeoutMs = deps.callTimeoutMs ?? MEDIA_HELPER_CALL_TIMEOUT_MS;
  let helper: LineHelper | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let active = 0;
  let disposed = false;

  const clearIdle = (): void => {
    if (!idleTimer) return;
    clearTimeout(idleTimer);
    idleTimer = null;
  };

  const stop = (): void => {
    clearIdle();
    helper?.close();
    helper = null;
  };

  const armIdle = (): void => {
    clearIdle();
    idleTimer = setTimeout(stop, idleMs);
    idleTimer.unref?.();
  };

  const acquire = async (): Promise<LineHelper> => {
    if (!helper || !helper.alive()) {
      helper = createLineHelper({
        command: buildMediaHelperCommand(),
        answerTimeoutMs: callTimeoutMs,
        readyTimeoutMs: callTimeoutMs,
        maxLineBytes: deps.maxLineBytes ?? MAX_LINE_BYTES,
        spawnFn: deps.spawnFn
      });
    }
    const current = helper;
    await current.ready();
    return current;
  };

  const call = async (
    repeatable: boolean,
    body: Record<string, unknown>
  ): Promise<Record<string, unknown>> => {
    if (disposed) throw new LineHelperError('Media helper closed', false);
    active += 1;
    clearIdle();
    try {
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await (await acquire()).request(body);
        } catch (error) {
          const retry =
            attempt === 0 &&
            !disposed &&
            error instanceof LineHelperError &&
            (repeatable || !error.sent);
          if (!retry) throw error;
        }
      }
    } finally {
      active -= 1;
      if (active === 0 && helper && !disposed) armIdle();
    }
  };

  return {
    list: async () => {
      const answer = await call(true, { cmd: 'list' });
      const { status, rows } = toAnswer(answer);
      if (status !== 'ok') {
        // The session manager may be stale; a new helper gets a fresh one on the next call.
        stop();
        throw new Error('The media helper could not list players');
      }
      // PowerShell may turn an empty array into null on its way to JSON; that is an empty list.
      return rows ?? [];
    },
    control: async (playerId, command) =>
      toAnswer(await call(false, { cmd: 'control', playerId, command })),
    seek: async (playerId, seconds) =>
      toAnswer(await call(false, { cmd: 'seek', playerId, seconds })),
    dispose: () => {
      disposed = true;
      stop();
    }
  };
};
