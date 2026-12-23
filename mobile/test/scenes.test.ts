import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SCENES,
  MAX_SCENE_DELAY_MS,
  MAX_SCENE_ITEMS,
  addScene,
  canSaveScene,
  dragTargetIndex,
  existingSceneItemIds,
  filterSceneItems,
  fitsDragHint,
  moveSceneItem,
  sceneIconItems,
  updateScene,
  parseStoredScenes,
  planSceneRun,
  removeItemFromScenes,
  runScene,
  sceneResultMessage,
  validateScene
} from '../src/services/scenes';
import type { LauncherItem } from '../src/types/launcher';

const tile = (id: string, name = id): LauncherItem => ({
  id,
  name,
  kind: 'app',
  target: id,
  icon: { set: 'Ionicons', name: 'apps', color: '#fff' }
});

const scene = (over: Record<string, unknown> = {}) => ({
  id: 's1',
  name: 'Stream',
  itemIds: ['obs', 'discord'],
  delayMs: 1000,
  ...over
});

test('a valid scene is accepted and its name is tidied', () => {
  assert.deepEqual(validateScene(scene({ name: '  Go   live ' })), {
    id: 's1',
    name: 'Go live',
    itemIds: ['obs', 'discord'],
    delayMs: 1000
  });
  assert.equal(validateScene(scene({ delayMs: 0 })).delayMs, 0);
  assert.equal(validateScene(scene({ delayMs: MAX_SCENE_DELAY_MS })).delayMs, MAX_SCENE_DELAY_MS);
});

test('a scene with the same tile twice keeps the first one only', () => {
  assert.deepEqual(validateScene(scene({ itemIds: ['obs', 'obs', 'discord'] })).itemIds, [
    'obs',
    'discord'
  ]);
});

test('validateScene rejects bad names, tile lists and delays', () => {
  const bad: Record<string, unknown>[] = [
    { name: '' },
    { name: '   ' },
    { name: 'x'.repeat(200) },
    { name: 42 },
    { id: '' },
    { itemIds: [] },
    { itemIds: 'obs' },
    { itemIds: ['obs', 7] },
    { itemIds: ['obs', ''] },
    { itemIds: Array.from({ length: MAX_SCENE_ITEMS + 1 }, (_, i) => `t${i}`) },
    { delayMs: -1 },
    { delayMs: MAX_SCENE_DELAY_MS + 1 },
    { delayMs: 1.5 },
    { delayMs: '1000' },
    { delayMs: NaN }
  ];
  for (const over of bad) {
    assert.throws(() => validateScene(scene(over)), JSON.stringify(over).slice(0, 40));
  }
  for (const value of [null, undefined, 'scene', 5, []]) {
    assert.throws(() => validateScene(value));
  }
});

test('exactly the maximum number of tiles is allowed', () => {
  const ids = Array.from({ length: MAX_SCENE_ITEMS }, (_, i) => `t${i}`);
  assert.equal(validateScene(scene({ itemIds: ids })).itemIds.length, MAX_SCENE_ITEMS);
});

test('planSceneRun keeps order and reports deleted tiles', () => {
  const items = [tile('discord'), tile('obs'), tile('spotify')];
  const plan = planSceneRun(
    validateScene(scene({ itemIds: ['obs', 'gone', 'discord', 'spotify'], delayMs: 500 })),
    items
  );
  assert.deepEqual(
    plan.run.map((item) => item.id),
    ['obs', 'discord', 'spotify']
  );
  assert.deepEqual(plan.missingIds, ['gone']);
  assert.equal(plan.delayMs, 500);
});

test('runScene waits between tiles but not after the last', async () => {
  const items = [tile('a'), tile('b'), tile('c')];
  const plan = planSceneRun(
    validateScene(scene({ itemIds: ['a', 'b', 'c'], delayMs: 750 })),
    items
  );
  const events: string[] = [];
  const result = await runScene(
    plan,
    async (item) => {
      events.push(`launch ${item.id}`);
      return true;
    },
    async (ms) => {
      events.push(`sleep ${ms}`);
    }
  );
  assert.deepEqual(events, ['launch a', 'sleep 750', 'launch b', 'sleep 750', 'launch c']);
  assert.deepEqual(result, { launched: ['a', 'b', 'c'], failed: [] });
});

test('runScene does not sleep when the delay is zero', async () => {
  const plan = planSceneRun(validateScene(scene({ itemIds: ['a', 'b'], delayMs: 0 })), [
    tile('a'),
    tile('b')
  ]);
  let sleeps = 0;
  await runScene(
    plan,
    async () => true,
    async () => {
      sleeps += 1;
    }
  );
  assert.equal(sleeps, 0);
});

test('runScene keeps going after a tile fails or throws', async () => {
  const items = [tile('a'), tile('b'), tile('c')];
  const plan = planSceneRun(validateScene(scene({ itemIds: ['a', 'b', 'c'], delayMs: 0 })), items);
  const result = await runScene(
    plan,
    async (item) => {
      if (item.id === 'a') return false;
      if (item.id === 'b') throw new Error('socket closed');
      return true;
    },
    async () => undefined
  );
  assert.deepEqual(result, { launched: ['c'], failed: ['a', 'b'] });
});

test('an empty plan launches nothing', async () => {
  const plan = planSceneRun(validateScene(scene({ itemIds: ['gone'] })), []);
  const result = await runScene(
    plan,
    async () => true,
    async () => undefined
  );
  assert.deepEqual(result, { launched: [], failed: [] });
});

test('the result message names failures and removed tiles', () => {
  const items = [tile('a', 'OBS'), tile('b', 'Discord'), tile('c', 'Spotify')];
  assert.equal(
    sceneResultMessage({ launched: ['a', 'c'], failed: ['b'] }, items, 3),
    'Launched 2 of 3. Failed: Discord'
  );
  assert.equal(
    sceneResultMessage({ launched: ['a', 'b', 'c'], failed: [] }, items, 3),
    'Launched 3 of 3'
  );
  assert.equal(
    sceneResultMessage({ launched: ['a'], failed: [] }, items, 2),
    'Launched 1 of 2. Failed: 1 removed tile'
  );
  assert.equal(
    sceneResultMessage({ launched: [], failed: ['a', 'b'] }, items, 2),
    'Launched 0 of 2. Failed: OBS, Discord'
  );
});

test('stored scenes survive a round trip and drop bad or duplicate entries', () => {
  const good = validateScene(scene());
  const raw = JSON.stringify([good, good, { id: 'x' }, null, { ...good, id: 's2', itemIds: [] }]);
  assert.deepEqual(parseStoredScenes(raw), [good]);
  assert.deepEqual(parseStoredScenes('not json'), []);
  assert.deepEqual(parseStoredScenes('{"a":1}'), []);
  assert.deepEqual(parseStoredScenes(''), []);
});

test('scenes are capped and names stay unique', () => {
  let scenes = [] as ReturnType<typeof validateScene>[];
  for (let i = 0; i < MAX_SCENES; i += 1) {
    const result = addScene(scenes, { name: `Scene ${i}`, itemIds: ['a'], delayMs: 0 }, `id${i}`);
    assert.ok(result.ok);
    if (result.ok) scenes = result.scenes;
  }
  const over = addScene(scenes, { name: 'One more', itemIds: ['a'], delayMs: 0 }, 'extra');
  assert.equal(over.ok, false);
  const dup = addScene(scenes.slice(0, 2), { name: 'scene 0', itemIds: ['a'], delayMs: 0 }, 'dup');
  assert.equal(dup.ok, false);
  const bad = addScene([], { name: '', itemIds: ['a'], delayMs: 0 }, 'bad');
  assert.equal(bad.ok, false);
});

test('deleting a tile removes it from scenes and drops scenes left empty', () => {
  const a = validateScene(scene({ id: 'a', itemIds: ['obs', 'discord'] }));
  const b = validateScene(scene({ id: 'b', name: 'Solo', itemIds: ['obs'] }));
  const after = removeItemFromScenes([a, b], 'obs');
  assert.deepEqual(
    after.map((s) => [s.id, s.itemIds]),
    [['a', ['discord']]]
  );
  assert.deepEqual(removeItemFromScenes([a], 'other'), [a]);
});

const scenesOf = (count: number) =>
  Array.from({ length: count }, (_, i) => scene({ id: `s${i}`, name: `Scene ${i}` }));

test('updateScene keeps the id and position and swaps the content', () => {
  const list = scenesOf(3);
  const result = updateScene(list, 's1', { name: ' Game  night ', itemIds: ['a'], delayMs: 500 });
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.deepEqual(
    result.scenes.map((s) => s.id),
    ['s0', 's1', 's2']
  );
  assert.deepEqual(result.scenes[1], {
    id: 's1',
    name: 'Game night',
    itemIds: ['a'],
    delayMs: 500
  });
});

test('updateScene allows keeping the same name and works at the scene limit', () => {
  const list = scenesOf(MAX_SCENES);
  const result = updateScene(list, 's2', { name: 'scene 2', itemIds: ['a'], delayMs: 0 });
  assert.ok(result.ok);
});

test('updateScene rejects an unknown id, another scene name and invalid drafts', () => {
  const list = scenesOf(2);
  const draft = { name: 'X', itemIds: ['a'], delayMs: 0 };
  assert.deepEqual(updateScene(list, 'nope', draft), {
    ok: false,
    error: 'That scene no longer exists'
  });
  const clash = updateScene(list, 's0', { ...draft, name: 'SCENE 1' });
  assert.deepEqual(clash, { ok: false, error: 'A scene with that name already exists' });
  assert.equal(updateScene(list, 's0', { ...draft, name: '   ' }).ok, false);
  assert.equal(updateScene(list, 's0', { ...draft, itemIds: [] }).ok, false);
  assert.equal(updateScene(list, 's0', { ...draft, delayMs: -1 }).ok, false);
});

test('moveSceneItem reorders and ignores out-of-range moves', () => {
  assert.deepEqual(moveSceneItem(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moveSceneItem(['a', 'b', 'c'], 2, 1), ['a', 'c', 'b']);
  assert.deepEqual(moveSceneItem(['a', 'b', 'c'], 0, 3), ['a', 'b', 'c']);
  assert.deepEqual(moveSceneItem(['a', 'b', 'c'], -1, 1), ['a', 'b', 'c']);
  assert.deepEqual(moveSceneItem([], 0, 0), []);
});

test('filterSceneItems matches names ignoring case and spaces', () => {
  const items = [tile('1', 'OBS Studio'), tile('2', 'Discord'), tile('3', 'Obsidian')];
  assert.deepEqual(
    filterSceneItems(items, '  obs ').map((i) => i.id),
    ['1', '3']
  );
  assert.equal(filterSceneItems(items, '').length, 3);
  assert.equal(filterSceneItems(items, '   ').length, 3);
  assert.equal(filterSceneItems(items, 'zzz').length, 0);
});

test('canSaveScene needs a non-blank name and at least one tile', () => {
  assert.equal(canSaveScene({ name: 'Stream', itemIds: ['a'], delayMs: 0 }), true);
  assert.equal(canSaveScene({ name: '  ', itemIds: ['a'], delayMs: 0 }), false);
  assert.equal(canSaveScene({ name: 'Stream', itemIds: [], delayMs: 0 }), false);
  const tooMany = Array.from({ length: MAX_SCENE_ITEMS + 1 }, (_, i) => `t${i}`);
  assert.equal(canSaveScene({ name: 'Stream', itemIds: tooMany, delayMs: 0 }), false);
});

test('sceneIconItems returns up to four existing tiles in order', () => {
  const items = ['a', 'b', 'c', 'd', 'e'].map((id) => tile(id));
  const s = scene({ itemIds: ['e', 'gone', 'a', 'b', 'c', 'd'] }) as never;
  assert.deepEqual(
    sceneIconItems(s, items).map((i) => i.id),
    ['e', 'a', 'b', 'c']
  );
  assert.equal(sceneIconItems(s, items, 2).length, 2);
  assert.deepEqual(sceneIconItems(scene({ itemIds: ['gone'] }) as never, items), []);
});

test('existingSceneItemIds drops deleted tiles so they are neither shown nor counted', () => {
  const items = [tile('a'), tile('c')];
  const s = scene({ itemIds: ['a', 'b', 'c'] }) as never;
  assert.deepEqual(existingSceneItemIds(s, items), ['a', 'c']);
});

test('dragTargetIndex follows the finger and stays inside the list', () => {
  assert.equal(dragTargetIndex(1, 0, 60, 4), 1);
  assert.equal(dragTargetIndex(1, 65, 60, 4), 2);
  assert.equal(dragTargetIndex(1, -95, 60, 4), 0);
  assert.equal(dragTargetIndex(1, 900, 60, 4), 3);
  assert.equal(dragTargetIndex(0, -900, 60, 4), 0);
  assert.equal(dragTargetIndex(2, 30, 0, 4), 0);
  assert.equal(dragTargetIndex(0, 10, 60, 0), 0);
});

test('fitsDragHint shows the hint only when it fits beside the icons', () => {
  const layout = {
    stripWidth: 320,
    count: 3,
    iconSize: 40,
    separator: 20,
    edgePadding: 16,
    hintWidth: 96
  };
  assert.equal(fitsDragHint(layout), true);
  assert.equal(fitsDragHint({ ...layout, count: 5 }), false);
  assert.equal(fitsDragHint({ ...layout, count: 1 }), false);
  assert.equal(fitsDragHint({ ...layout, stripWidth: 0 }), false);
  // Exactly enough room: 16 + (3 * 40 + 2 * 20) + 96 + 16 = 288.
  assert.equal(fitsDragHint({ ...layout, stripWidth: 288 }), true);
  assert.equal(fitsDragHint({ ...layout, stripWidth: 287 }), false);
});
