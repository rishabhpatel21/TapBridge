import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultItems } from '../src/data/defaultItems';
import {
  isLauncherItem,
  parseStoredItems,
  removeLauncherItem,
  updateLauncherItem,
  upsertLauncherItem
} from '../src/services/launcherItems';
import { isTerminalFailure } from '../src/services/pairingSteps';
import { formatPairedAt } from '../src/services/relativeTime';
import { buildWebsiteIcon, getWebsiteFaviconUri, normalizeUrl } from '../src/utils/website';
import type { LauncherItem } from '../src/types/launcher';
import type { PairingProgressStep } from '../src/types/pairing';

const item = (id: string, name = id): LauncherItem => ({
  id,
  name,
  kind: 'app',
  target: id,
  icon: { set: 'Ionicons', name: 'apps', color: '#fff' }
});

test('the bundled default tiles are all valid with unique ids', () => {
  assert.ok(defaultItems.every(isLauncherItem));
  assert.equal(new Set(defaultItems.map((i) => i.id)).size, defaultItems.length);
});

test('parseStoredItems round-trips a saved list', () => {
  const saved = [item('a'), { ...item('b'), kind: 'website' as const, category: 'media' as const }];
  assert.deepEqual(parseStoredItems(JSON.stringify(saved)), saved);
});

test('parseStoredItems keeps an intentionally empty list', () => {
  assert.deepEqual(parseStoredItems('[]'), []);
});

test('parseStoredItems rejects corrupt or wrongly shaped storage', () => {
  assert.equal(parseStoredItems('{oops'), null);
  assert.equal(parseStoredItems('{"a":1}'), null);
  assert.equal(parseStoredItems('"text"'), null);
  assert.equal(parseStoredItems('[1,"x",null]'), null);
});

test('parseStoredItems drops bad and duplicate entries but keeps good ones', () => {
  const raw = JSON.stringify([
    item('a'),
    { ...item('b'), kind: 'shell' },
    { ...item('c'), icon: 'nope' },
    { ...item('d'), category: 'secret' },
    { ...item('e'), icon: { set: 'Evil', name: 'x', color: '#000' } },
    item('a', 'duplicate'),
    item('f')
  ]);
  assert.deepEqual(
    parseStoredItems(raw)?.map((i) => i.id),
    ['a', 'f']
  );
});

test('image icons need a uri', () => {
  assert.equal(isLauncherItem({ ...item('a'), icon: { type: 'image', uri: '' } }), false);
  assert.equal(
    isLauncherItem({ ...item('a'), icon: { type: 'image', uri: 'https://x/y.png' } }),
    true
  );
});

test('upsert adds new items and replaces existing ones in place', () => {
  const list = [item('a'), item('b')];
  assert.deepEqual(
    upsertLauncherItem(list, item('c')).map((i) => i.id),
    ['a', 'b', 'c']
  );
  const replaced = upsertLauncherItem(list, item('a', 'Renamed'));
  assert.deepEqual(
    replaced.map((i) => i.name),
    ['Renamed', 'b']
  );
  assert.equal(list[0].name, 'a');
});

test('update ignores unknown ids and remove deletes only the match', () => {
  const list = [item('a'), item('b')];
  assert.deepEqual(updateLauncherItem(list, item('zzz')), list);
  assert.deepEqual(
    removeLauncherItem(list, 'a').map((i) => i.id),
    ['b']
  );
  assert.deepEqual(removeLauncherItem(list, 'missing'), list);
});

test('pairing steps: only the four failure states are terminal failures', () => {
  const failures: PairingProgressStep[] = ['rejected', 'expired', 'cancelled', 'failed'];
  for (const step of failures) assert.equal(isTerminalFailure(step), true);
  for (const step of [
    'connecting',
    'waiting_approval',
    'done'
  ] as unknown as PairingProgressStep[]) {
    assert.equal(isTerminalFailure(step), false);
  }
});

test('formatPairedAt handles missing and invalid timestamps', () => {
  assert.equal(formatPairedAt(null), 'Never connected');
  assert.equal(formatPairedAt(0), 'Never connected');
  assert.equal(formatPairedAt(Number.MAX_SAFE_INTEGER), 'Paired');
  assert.equal(formatPairedAt(1_700_000_000_000), new Date(1_700_000_000_000).toLocaleString());
});

test('website helpers normalize input and build a favicon icon', () => {
  assert.equal(normalizeUrl('  '), null);
  assert.equal(normalizeUrl('example.com')?.href, 'https://example.com/');
  assert.equal(normalizeUrl('http://example.com/a')?.href, 'http://example.com/a');
  assert.equal(getWebsiteFaviconUri(''), null);
  assert.match(
    getWebsiteFaviconUri('example.com') ?? '',
    /domain_url=https%3A%2F%2Fexample\.com%2F/
  );
  assert.equal(buildWebsiteIcon('')?.type, undefined);
  assert.equal(buildWebsiteIcon('example.com')?.type, 'image');
});
