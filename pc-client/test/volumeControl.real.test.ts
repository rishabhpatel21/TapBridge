import test from 'node:test';
import assert from 'node:assert/strict';
import { readVolume, type VolumeFailure } from '../src/volumeControl';

/**
 * Runs the real PowerShell and C# audio code on Windows. It only reads: the volume and the mute
 * state are never changed. A machine with no audio device (a CI runner) must fail with the
 * "no device" error; "class not registered" means the COM class id is wrong.
 */
const onWindows = process.platform === 'win32';
/** The first compile on a cold CI machine takes much longer than a warm PC. */
const COLD_COMPILE_MS = 60_000;
const NO_DEVICE = /0x80070490|Element not found/i;
const CLASS_NOT_REGISTERED = /0x80040154|Class not registered|REGDB_E_CLASSNOTREG/i;

test(
  'the real audio read gives a level and a mute state, or the no-device error',
  { skip: !onWindows, timeout: COLD_COMPILE_MS + 15_000 },
  async () => {
    const failures: VolumeFailure[] = [];
    const result = await readVolume({
      timeoutMs: COLD_COMPILE_MS,
      onFailure: (failure) => failures.push(failure)
    });
    if (result.ok) {
      const { level, muted } = result.reading;
      assert.ok(typeof level === 'number' && level >= 0 && level <= 100, `level ${level}`);
      assert.equal(typeof muted, 'boolean');
      return;
    }
    const detail = failures.map((failure) => failure.detail).join(' | ');
    assert.doesNotMatch(detail, CLASS_NOT_REGISTERED, 'the COM class id is wrong');
    assert.match(detail, NO_DEVICE, `unexpected failure: ${detail}`);
  }
);
