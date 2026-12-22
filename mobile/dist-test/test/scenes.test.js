"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const scenes_1 = require("../src/services/scenes");
const tile = (id, name = id) => ({
    id,
    name,
    kind: 'app',
    target: id,
    icon: { set: 'Ionicons', name: 'apps', color: '#fff' }
});
const scene = (over = {}) => ({
    id: 's1',
    name: 'Stream',
    itemIds: ['obs', 'discord'],
    delayMs: 1000,
    ...over
});
(0, node_test_1.default)('a valid scene is accepted and its name is tidied', () => {
    strict_1.default.deepEqual((0, scenes_1.validateScene)(scene({ name: '  Go   live ' })), {
        id: 's1',
        name: 'Go live',
        itemIds: ['obs', 'discord'],
        delayMs: 1000
    });
    strict_1.default.equal((0, scenes_1.validateScene)(scene({ delayMs: 0 })).delayMs, 0);
    strict_1.default.equal((0, scenes_1.validateScene)(scene({ delayMs: scenes_1.MAX_SCENE_DELAY_MS })).delayMs, scenes_1.MAX_SCENE_DELAY_MS);
});
(0, node_test_1.default)('a scene with the same tile twice keeps the first one only', () => {
    strict_1.default.deepEqual((0, scenes_1.validateScene)(scene({ itemIds: ['obs', 'obs', 'discord'] })).itemIds, [
        'obs',
        'discord'
    ]);
});
(0, node_test_1.default)('validateScene rejects bad names, tile lists and delays', () => {
    const bad = [
        { name: '' },
        { name: '   ' },
        { name: 'x'.repeat(200) },
        { name: 42 },
        { id: '' },
        { itemIds: [] },
        { itemIds: 'obs' },
        { itemIds: ['obs', 7] },
        { itemIds: ['obs', ''] },
        { itemIds: Array.from({ length: scenes_1.MAX_SCENE_ITEMS + 1 }, (_, i) => `t${i}`) },
        { delayMs: -1 },
        { delayMs: scenes_1.MAX_SCENE_DELAY_MS + 1 },
        { delayMs: 1.5 },
        { delayMs: '1000' },
        { delayMs: NaN }
    ];
    for (const over of bad) {
        strict_1.default.throws(() => (0, scenes_1.validateScene)(scene(over)), JSON.stringify(over).slice(0, 40));
    }
    for (const value of [null, undefined, 'scene', 5, []]) {
        strict_1.default.throws(() => (0, scenes_1.validateScene)(value));
    }
});
(0, node_test_1.default)('exactly the maximum number of tiles is allowed', () => {
    const ids = Array.from({ length: scenes_1.MAX_SCENE_ITEMS }, (_, i) => `t${i}`);
    strict_1.default.equal((0, scenes_1.validateScene)(scene({ itemIds: ids })).itemIds.length, scenes_1.MAX_SCENE_ITEMS);
});
(0, node_test_1.default)('planSceneRun keeps order and reports deleted tiles', () => {
    const items = [tile('discord'), tile('obs'), tile('spotify')];
    const plan = (0, scenes_1.planSceneRun)((0, scenes_1.validateScene)(scene({ itemIds: ['obs', 'gone', 'discord', 'spotify'], delayMs: 500 })), items);
    strict_1.default.deepEqual(plan.run.map((item) => item.id), ['obs', 'discord', 'spotify']);
    strict_1.default.deepEqual(plan.missingIds, ['gone']);
    strict_1.default.equal(plan.delayMs, 500);
});
(0, node_test_1.default)('runScene waits between tiles but not after the last', async () => {
    const items = [tile('a'), tile('b'), tile('c')];
    const plan = (0, scenes_1.planSceneRun)((0, scenes_1.validateScene)(scene({ itemIds: ['a', 'b', 'c'], delayMs: 750 })), items);
    const events = [];
    const result = await (0, scenes_1.runScene)(plan, async (item) => {
        events.push(`launch ${item.id}`);
        return true;
    }, async (ms) => {
        events.push(`sleep ${ms}`);
    });
    strict_1.default.deepEqual(events, ['launch a', 'sleep 750', 'launch b', 'sleep 750', 'launch c']);
    strict_1.default.deepEqual(result, { launched: ['a', 'b', 'c'], failed: [] });
});
(0, node_test_1.default)('runScene does not sleep when the delay is zero', async () => {
    const plan = (0, scenes_1.planSceneRun)((0, scenes_1.validateScene)(scene({ itemIds: ['a', 'b'], delayMs: 0 })), [
        tile('a'),
        tile('b')
    ]);
    let sleeps = 0;
    await (0, scenes_1.runScene)(plan, async () => true, async () => {
        sleeps += 1;
    });
    strict_1.default.equal(sleeps, 0);
});
(0, node_test_1.default)('runScene keeps going after a tile fails or throws', async () => {
    const items = [tile('a'), tile('b'), tile('c')];
    const plan = (0, scenes_1.planSceneRun)((0, scenes_1.validateScene)(scene({ itemIds: ['a', 'b', 'c'], delayMs: 0 })), items);
    const result = await (0, scenes_1.runScene)(plan, async (item) => {
        if (item.id === 'a')
            return false;
        if (item.id === 'b')
            throw new Error('socket closed');
        return true;
    }, async () => undefined);
    strict_1.default.deepEqual(result, { launched: ['c'], failed: ['a', 'b'] });
});
(0, node_test_1.default)('an empty plan launches nothing', async () => {
    const plan = (0, scenes_1.planSceneRun)((0, scenes_1.validateScene)(scene({ itemIds: ['gone'] })), []);
    const result = await (0, scenes_1.runScene)(plan, async () => true, async () => undefined);
    strict_1.default.deepEqual(result, { launched: [], failed: [] });
});
(0, node_test_1.default)('the result message names failures and removed tiles', () => {
    const items = [tile('a', 'OBS'), tile('b', 'Discord'), tile('c', 'Spotify')];
    strict_1.default.equal((0, scenes_1.sceneResultMessage)({ launched: ['a', 'c'], failed: ['b'] }, items, 3), 'Launched 2 of 3. Failed: Discord');
    strict_1.default.equal((0, scenes_1.sceneResultMessage)({ launched: ['a', 'b', 'c'], failed: [] }, items, 3), 'Launched 3 of 3');
    strict_1.default.equal((0, scenes_1.sceneResultMessage)({ launched: ['a'], failed: [] }, items, 2), 'Launched 1 of 2. Failed: 1 removed tile');
    strict_1.default.equal((0, scenes_1.sceneResultMessage)({ launched: [], failed: ['a', 'b'] }, items, 2), 'Launched 0 of 2. Failed: OBS, Discord');
});
(0, node_test_1.default)('stored scenes survive a round trip and drop bad or duplicate entries', () => {
    const good = (0, scenes_1.validateScene)(scene());
    const raw = JSON.stringify([good, good, { id: 'x' }, null, { ...good, id: 's2', itemIds: [] }]);
    strict_1.default.deepEqual((0, scenes_1.parseStoredScenes)(raw), [good]);
    strict_1.default.deepEqual((0, scenes_1.parseStoredScenes)('not json'), []);
    strict_1.default.deepEqual((0, scenes_1.parseStoredScenes)('{"a":1}'), []);
    strict_1.default.deepEqual((0, scenes_1.parseStoredScenes)(''), []);
});
(0, node_test_1.default)('scenes are capped and names stay unique', () => {
    let scenes = [];
    for (let i = 0; i < scenes_1.MAX_SCENES; i += 1) {
        const result = (0, scenes_1.addScene)(scenes, { name: `Scene ${i}`, itemIds: ['a'], delayMs: 0 }, `id${i}`);
        strict_1.default.ok(result.ok);
        if (result.ok)
            scenes = result.scenes;
    }
    const over = (0, scenes_1.addScene)(scenes, { name: 'One more', itemIds: ['a'], delayMs: 0 }, 'extra');
    strict_1.default.equal(over.ok, false);
    const dup = (0, scenes_1.addScene)(scenes.slice(0, 2), { name: 'scene 0', itemIds: ['a'], delayMs: 0 }, 'dup');
    strict_1.default.equal(dup.ok, false);
    const bad = (0, scenes_1.addScene)([], { name: '', itemIds: ['a'], delayMs: 0 }, 'bad');
    strict_1.default.equal(bad.ok, false);
});
(0, node_test_1.default)('deleting a tile removes it from scenes and drops scenes left empty', () => {
    const a = (0, scenes_1.validateScene)(scene({ id: 'a', itemIds: ['obs', 'discord'] }));
    const b = (0, scenes_1.validateScene)(scene({ id: 'b', name: 'Solo', itemIds: ['obs'] }));
    const after = (0, scenes_1.removeItemFromScenes)([a, b], 'obs');
    strict_1.default.deepEqual(after.map((s) => [s.id, s.itemIds]), [['a', ['discord']]]);
    strict_1.default.deepEqual((0, scenes_1.removeItemFromScenes)([a], 'other'), [a]);
});
