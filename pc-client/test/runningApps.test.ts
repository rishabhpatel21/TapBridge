import test from 'node:test';
import assert from 'node:assert/strict';
import { findRunningAppIds, matchRunningApps, parseProcessList } from '../src/runningApps';
import { parseClientMessage } from '../src/protocol';

const apps = [
  { id: 'chrome', name: 'Google Chrome', target: 'C:\\Program Files\\Google\\Chrome\\chrome.exe' },
  { id: 'spotify', name: 'Spotify', target: '/usr/bin/spotify' },
  { id: 'notes', name: 'Notes', target: '/usr/bin/gnome-text-editor' }
];

test('parses tasklist csv output into normalized names', () => {
  const out =
    '"Chrome.exe","123","Console","1","10,000 K"\r\n"Spotify.exe","9","Console","1","5 K"\r\n';
  assert.deepEqual(parseProcessList('win32', out), ['chrome', 'spotify']);
});

test('parses ps output and keeps only the base name', () => {
  const out = '/usr/bin/spotify\n/sbin/init\nbash\n';
  assert.deepEqual(parseProcessList('linux', out), ['spotify', 'init', 'bash']);
});

test('matches running processes to discovered apps by executable or name', () => {
  assert.deepEqual(matchRunningApps(apps, ['chrome', 'bash']), ['chrome']);
  assert.deepEqual(matchRunningApps(apps, ['spotify']), ['spotify']);
  assert.deepEqual(matchRunningApps(apps, []), []);
});

test('findRunningAppIds propagates lister failures to the caller', async () => {
  await assert.rejects(
    findRunningAppIds(apps, 'linux', async () => {
      throw new Error('ps failed');
    })
  );
  assert.deepEqual(await findRunningAppIds(apps, 'linux', async () => ['spotify']), ['spotify']);
});

test('list_running is accepted without a payload', () => {
  assert.deepEqual(parseClientMessage({ type: 'list_running' }), {
    ok: true,
    message: { type: 'list_running' }
  });
});
