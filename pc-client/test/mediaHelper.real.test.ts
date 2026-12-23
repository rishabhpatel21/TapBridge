import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaHelper } from '../src/mediaHelper';
import { execFileSync } from 'child_process';
import { MEDIA_HELPER_SCRIPT } from '../src/mediaHelper';
import { createMediaControl } from '../src/mediaSessions';

/**
 * These run the real PowerShell helper on a Windows machine. They only read: they never send a
 * play, pause, skip or seek to a real player, because the ids used here match no session.
 */
const onWindows = process.platform === 'win32';
const SLOW_MS = 90_000;
/** The first start on a cold CI machine takes much longer than a warm PC. */
const COLD_START_MS = 60_000;
const NO_SUCH_PLAYER = 'tapbridge-real-test-no-such-player';

test(
  'the real helper starts, lists an array, answers not_found for an unknown player and ends',
  { skip: !onWindows, timeout: SLOW_MS },
  async () => {
    const helper = createMediaHelper({ callTimeoutMs: COLD_START_MS });
    try {
      assert.ok(Array.isArray(await helper.list()));
      const control = await helper.control(NO_SUCH_PLAYER, 'play_pause');
      assert.equal(control.status, 'not_found');
      assert.equal(control.rows, null);
      const seek = await helper.seek(NO_SUCH_PLAYER, 5);
      assert.equal(seek.status, 'not_found');
      // A hostile id is only data: it finds nothing and runs nothing.
      const hostile = await helper.control(`"; exit; $(calc) \u0928\u092e`, 'next');
      assert.equal(hostile.status, 'not_found');
      assert.ok(Array.isArray(await helper.list()), 'the helper still answers afterwards');
    } finally {
      helper.dispose();
    }
  }
);

test(
  'the real media control gives the same results and codes as before',
  { skip: !onWindows, timeout: SLOW_MS },
  async () => {
    const media = createMediaControl({ platform: 'win32' });
    try {
      const listed = await media.list();
      assert.equal(listed.ok, true);
      const gone = await media.control(NO_SUCH_PLAYER, 'play_pause');
      assert.equal(!gone.ok && gone.code, 'player_not_found');
      assert.equal(!gone.ok && gone.message, 'That player is no longer running');
    } finally {
      media.dispose?.();
    }
  }
);

test(
  'the real settle check waits for a final state, ignores Changing, and never passes 300 ms',
  { skip: !onWindows, timeout: SLOW_MS },
  () => {
    const from = MEDIA_HELPER_SCRIPT.indexOf('function Get-Key');
    const to = MEDIA_HELPER_SCRIPT.indexOf('function Invoke-Control');
    const script = `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; $propsType = $null
${MEDIA_HELPER_SCRIPT.slice(from, to)}
function New-Fake($states) {
  $o = New-Object psobject
  $o | Add-Member NoteProperty States $states
  $o | Add-Member NoteProperty Reads 0
  $o | Add-Member ScriptMethod GetPlaybackInfo {
    $i = [math]::Min($this.Reads, $this.States.Count - 1)
    $this.Reads = $this.Reads + 1
    [pscustomobject]@{ PlaybackStatus = $this.States[$i] }
  }
  $o
}
function Time-It($states) {
  $s = New-Fake $states
  $before = Get-Key $s 'state'
  $clock = [Diagnostics.Stopwatch]::StartNew()
  Wait-Settled $s $before 'state'
  "$($clock.ElapsedMilliseconds),$($s.Reads)"
}
"early=" + (Time-It @('Playing', 'Paused'))
"changing=" + (Time-It @('Playing', 'Changing', 'Changing', 'Paused'))
"opened=" + (Time-It @('Playing', 'Opened', 'Opened', 'Opened', 'Opened', 'Opened', 'Opened', 'Opened', 'Opened', 'Opened', 'Opened', 'Opened'))
"never=" + (Time-It @('Playing'))`;
    const output = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64')
      ],
      { encoding: 'utf8', timeout: COLD_START_MS }
    );
    const read = (name: string): { ms: number; reads: number } => {
      const match = new RegExp(`^${name}=(\\d+),(\\d+)`, 'm').exec(output);
      assert.ok(match, `${name} in ${output}`);
      return { ms: Number(match[1]), reads: Number(match[2]) };
    };
    // A final state ends the wait early, plus the 60 ms extra.
    assert.ok(read('early').ms >= 60, `early ${read('early').ms}`);
    assert.equal(read('early').reads, 2, 'one read before, one that sees the final state');
    // Changing is not settled: the wait goes on until the final state shows up.
    assert.equal(read('changing').reads, 4, 'Changing is not accepted, Paused is');
    assert.ok(read('changing').ms >= read('early').ms - 50);
    // A state that never finishes, or never changes, is cut off at about 300 ms.
    for (const name of ['opened', 'never']) {
      assert.ok(read(name).ms >= 280 && read(name).ms < 700, `${name} ${read(name).ms}`);
    }
  }
);
