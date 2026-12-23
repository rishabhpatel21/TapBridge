import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaHelper } from '../src/mediaHelper';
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
