import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_SCENES,
  MAX_SCENE_DELAY_MS,
  MAX_SCENE_ITEMS,
  addScene,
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
