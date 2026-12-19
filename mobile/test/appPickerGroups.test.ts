import test from 'node:test';
import assert from 'node:assert/strict';
import { groupIdsByItem, groupName, resolveTargetGroup } from '../src/services/appPickerGroups';
import { DEFAULT_GROUPS } from '../src/services/launcherGroups';
import type { LauncherItem } from '../src/types/launcher';

const tile = (id: string, category?: string): LauncherItem => ({
  id,
  name: id,
  kind: 'app',
  target: id,
  icon: { set: 'Ionicons', name: 'apps', color: '#fff' },
  category
});

test('added apps map to the group they show in', () => {
  assert.deepEqual(
    groupIdsByItem([tile('a', 'games'), tile('b'), tile('c', 'gone')], DEFAULT_GROUPS),
    {
      a: 'games',
      b: 'work',
      c: 'work'
    }
  );
});

test('group names resolve and unknown ids give an empty label', () => {
  assert.equal(groupName(DEFAULT_GROUPS, 'media'), 'Media');
  assert.equal(groupName(DEFAULT_GROUPS, 'nope'), '');
  assert.equal(groupName(DEFAULT_GROUPS, undefined), '');
});

test('the target group falls back to the first when the choice is gone', () => {
  assert.equal(resolveTargetGroup(DEFAULT_GROUPS, 'games'), 'games');
  assert.equal(resolveTargetGroup(DEFAULT_GROUPS, 'deleted'), 'work');
  assert.equal(resolveTargetGroup(DEFAULT_GROUPS, null), 'work');
  assert.equal(resolveTargetGroup([], 'x'), '');
});
