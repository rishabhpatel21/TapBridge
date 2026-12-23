import test from 'node:test';
import assert from 'node:assert/strict';
import { runPowerShell } from '../src/windowsScript';
import { createProcessHelper } from '../src/placementHelper';
import { chooseScreen, validWindows } from '../src/windowPlacement';

/**
 * These run the real PowerShell and C# on a Windows machine, because the unit tests never compile
 * the script (a constant that only the helper part defines once broke the plain list unseen).
 * They only read: nothing is moved, focused or closed.
 */
const onWindows = process.platform === 'win32';
const SLOW_MS = 90_000;
/** The first compile on a cold CI machine takes longer than the 8 s a running PC allows. */
const COLD_COMPILE_MS = 60_000;

test(
  'the real one-shot list script compiles and prints windows and screens',
  { skip: !onWindows, timeout: SLOW_MS },
  async () => {
    const output = await runPowerShell({ mode: 'list' }, COLD_COMPILE_MS);
    const parsed = JSON.parse(output.trim()) as { windows?: unknown; screens?: unknown };
    assert.ok(Array.isArray(parsed.windows) || parsed.windows === undefined);
    assert.ok(Array.isArray(parsed.screens), 'screens are listed');
    assert.ok((parsed.screens as unknown[]).length >= 1);
    for (const row of (parsed.windows as Record<string, unknown>[] | undefined) ?? []) {
      assert.equal(typeof row.exe, 'string');
      assert.equal(typeof row.iconic, 'boolean');
      assert.equal(typeof row.front, 'boolean');
    }
  }
);

test(
  'the real helper becomes ready, lists windows with their flags and ends when closed',
  { skip: !onWindows, timeout: SLOW_MS },
  async () => {
    const helper = createProcessHelper({ answerTimeoutMs: 60_000 });
    try {
      await helper.ready();
      const snapshot = await helper.list();
      const rows = Array.isArray(snapshot.windows) ? snapshot.windows : [];
      assert.equal(validWindows(rows).length, rows.length, 'every row has the expected shape');
      for (const row of validWindows(rows)) assert.equal(typeof row.sizable, 'boolean');
      assert.ok(chooseScreen(snapshot.screens, 'scr:0000000000000000'), 'screens usable');
      assert.equal(helper.alive?.(), true);
    } finally {
      helper.close();
    }
    assert.equal(helper.alive?.(), false);
  }
);
