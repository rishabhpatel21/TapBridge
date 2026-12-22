import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_GROUPS,
  MAX_GROUPS,
  MAX_GROUP_NAME_LENGTH,
  addGroup,
  groupIdForItem,
  moveGroup,
  parseStoredGroups,
  reassignItemsFromGroup,
  removeGroup,
  renameGroup,
  validateGroupName
} from '../src/services/launcherGroups';
import { filterByCategory, itemCategory } from '../src/services/launcherCategories';
import { parseStoredItems } from '../src/services/launcherItems';
import type { LauncherItem } from '../src/types/launcher';

const tile = (id: string, category?: string): LauncherItem => ({
  id,
  name: id,
  kind: 'app',
  target: id,
  icon: { set: 'Ionicons', name: 'apps', color: '#fff' },
  category
});

test('the default groups keep the old built-in ids', () => {
  assert.deepEqual(
    DEFAULT_GROUPS.map((g) => g.id),
    ['work', 'games', 'media']
  );
});

test('parseStoredGroups keeps good groups and drops bad and duplicate ones', () => {
  const raw = JSON.stringify([
    { id: 'a', name: '  Study  ' },
    { id: 'a', name: 'Duplicate' },
    { id: '', name: 'No id' },
    { id: 'b', name: '   ' },
    { id: 'c', name: 42 },
    'text',
    { id: 'd', name: 'x'.repeat(50) }
  ]);
  const groups = parseStoredGroups(raw);
  assert.deepEqual(
    groups?.map((g) => g.id),
    ['a', 'd']
  );
  assert.equal(groups?.[0].name, 'Study');
  assert.equal(groups?.[1].name.length, MAX_GROUP_NAME_LENGTH);
});

test('parseStoredGroups returns null for nothing usable', () => {
  assert.equal(parseStoredGroups('{oops'), null);
  assert.equal(parseStoredGroups('[]'), null);
  assert.equal(parseStoredGroups('{"a":1}'), null);
  assert.equal(parseStoredGroups('[{"id":1}]'), null);
});

test('group names are trimmed, bounded and unique ignoring case', () => {
  assert.deepEqual(validateGroupName('  Dev   tools ', DEFAULT_GROUPS), {
    ok: true,
    name: 'Dev tools'
  });
  assert.equal(validateGroupName('   ', DEFAULT_GROUPS).ok, false);
  assert.equal(validateGroupName('x'.repeat(MAX_GROUP_NAME_LENGTH + 1), DEFAULT_GROUPS).ok, false);
  assert.equal(validateGroupName('WORK', DEFAULT_GROUPS).ok, false);
  assert.equal(validateGroupName('work', DEFAULT_GROUPS, 'work').ok, true);
});

test('addGroup appends, refuses duplicates and caps the count', () => {
  const added = addGroup(DEFAULT_GROUPS, 'School', 'g1');
  assert.ok(added.ok);
  assert.equal(added.ok && added.groups.length, 4);
  assert.equal(addGroup(DEFAULT_GROUPS, 'games', 'g2').ok, false);
  let groups = [...DEFAULT_GROUPS];
  for (let i = groups.length; i < MAX_GROUPS; i += 1) {
    groups = [...groups, { id: `x${i}`, name: `G${i}` }];
  }
  assert.equal(addGroup(groups, 'One more', 'z').ok, false);
});

test('renameGroup changes only the target and validates the name', () => {
  const renamed = renameGroup(DEFAULT_GROUPS, 'games', 'Play');
  assert.ok(renamed.ok);
  assert.deepEqual(renamed.ok && renamed.groups.map((g) => g.name), ['Work', 'Play', 'Media']);
  assert.equal(renameGroup(DEFAULT_GROUPS, 'games', 'Work').ok, false);
  assert.equal(renameGroup(DEFAULT_GROUPS, 'nope', 'X').ok, false);
});

test('removeGroup refuses to delete the last group or an unknown one', () => {
  const removed = removeGroup(DEFAULT_GROUPS, 'games');
  assert.ok(removed.ok);
  assert.deepEqual(removed.ok && removed.groups.map((g) => g.id), ['work', 'media']);
  assert.equal(removeGroup([{ id: 'only', name: 'Only' }], 'only').ok, false);
  assert.equal(removeGroup(DEFAULT_GROUPS, 'nope').ok, false);
});

test('moveGroup reorders the tabs', () => {
  assert.deepEqual(
    moveGroup(DEFAULT_GROUPS, 2, 0).map((g) => g.id),
    ['media', 'work', 'games']
  );
});

test('tiles in unknown groups show in the first group', () => {
  assert.equal(groupIdForItem(tile('a'), DEFAULT_GROUPS), 'work');
  assert.equal(groupIdForItem(tile('a', 'gone'), DEFAULT_GROUPS), 'work');
  assert.equal(itemCategory(tile('a', 'games'), DEFAULT_GROUPS), 'games');
  const groups = [{ id: 'z', name: 'Z' }];
  assert.deepEqual(
    filterByCategory([tile('a', 'work'), tile('b', 'z')], 'z', groups).map((i) => i.id),
    ['a', 'b']
  );
});

test('deleting a group moves its tiles and leaves others alone', () => {
  const items = [tile('a', 'games'), tile('b', 'media'), tile('c')];
  const next = reassignItemsFromGroup(items, 'games', 'work');
  assert.deepEqual(
    next.map((i) => i.category),
    ['work', 'media', undefined]
  );
  assert.equal(items[0].category, 'games');
});

test('saved tiles with a custom group id still load', () => {
  const raw = JSON.stringify([tile('a', 'my-group-1'), tile('b', '')]);
  assert.deepEqual(
    parseStoredItems(raw)?.map((i) => i.id),
    ['a']
  );
});
