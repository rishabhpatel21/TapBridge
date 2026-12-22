import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  ACTIVITY_FILE_NAME,
  ActivityStore,
  MAX_ACTIVITY_ENTRIES,
  loadActivity,
  parseActivityFile
} from '../src/activityStore';
import { ActivityEntry } from '../src/types';

const makeDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-activity-'));
const entry = (n: number, extra: Partial<ActivityEntry> = {}): ActivityEntry => ({
  id: `id${n}`,
  ts: 1_000 + n,
  kind: 'launch',
  message: `Launched app ${n}`,
  ...extra
});

test('entries survive a restart (flush then reload)', () => {
  const file = path.join(makeDir(), ACTIVITY_FILE_NAME);
  const first = new ActivityStore(file);
  first.add(entry(1, { deviceName: 'Pixel', outcome: 'ok' }));
  first.add(entry(2));
  first.flush();

  const second = new ActivityStore(file);
  assert.deepEqual(
    second.list().map((e) => e.id),
    ['id2', 'id1']
  );
  assert.equal(second.list()[1].deviceName, 'Pixel');
});

test('list is capped at the maximum, newest first', () => {
  const file = path.join(makeDir(), ACTIVITY_FILE_NAME);
  const store = new ActivityStore(file);
  for (let i = 0; i < MAX_ACTIVITY_ENTRIES + 10; i += 1) store.add(entry(i));
  store.flush();
  const list = loadActivity(file);
  assert.equal(list.length, MAX_ACTIVITY_ENTRIES);
  assert.equal(list[0].id, `id${MAX_ACTIVITY_ENTRIES + 9}`);
});

test('missing, corrupt or non-array files load as empty', () => {
  const dir = makeDir();
  assert.deepEqual(loadActivity(path.join(dir, 'nope.json')), []);
  const bad = path.join(dir, 'bad.json');
  fs.writeFileSync(bad, '{not json');
  assert.deepEqual(loadActivity(bad), []);
  assert.deepEqual(parseActivityFile('{"a":1}'), []);
});

test('malformed entries are dropped and valid ones kept', () => {
  const raw = JSON.stringify([
    entry(1),
    { id: 'x', ts: 'now', kind: 'launch', message: 'bad ts' },
    { id: 'y', ts: 5, kind: 'nope', message: 'bad kind' },
    { id: 'z', ts: 5, kind: 'auth', message: 'x'.repeat(5000) },
    null,
    'str'
  ]);
  assert.deepEqual(
    parseActivityFile(raw).map((e) => e.id),
    ['id1']
  );
});

test('oversized files are ignored', () => {
  const file = path.join(makeDir(), ACTIVITY_FILE_NAME);
  fs.writeFileSync(file, ' '.repeat(300 * 1024));
  assert.deepEqual(loadActivity(file), []);
});

test('save errors are reported, not thrown', () => {
  const dir = makeDir();
  const blocker = path.join(dir, 'file');
  fs.writeFileSync(blocker, 'x');
  const errors: unknown[] = [];
  const store = new ActivityStore(path.join(blocker, ACTIVITY_FILE_NAME), (e) => errors.push(e));
  store.add(entry(1));
  store.flush();
  assert.equal(errors.length, 1);
  assert.equal(store.list().length, 1);
});

test('flush with nothing pending does not write', () => {
  const file = path.join(makeDir(), ACTIVITY_FILE_NAME);
  new ActivityStore(file).flush();
  assert.equal(fs.existsSync(file), false);
});
