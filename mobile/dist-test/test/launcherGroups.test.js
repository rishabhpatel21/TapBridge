"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const launcherGroups_1 = require("../src/services/launcherGroups");
const launcherCategories_1 = require("../src/services/launcherCategories");
const launcherItems_1 = require("../src/services/launcherItems");
const tile = (id, category) => ({
    id,
    name: id,
    kind: 'app',
    target: id,
    icon: { set: 'Ionicons', name: 'apps', color: '#fff' },
    category
});
(0, node_test_1.default)('the default groups keep the old built-in ids', () => {
    strict_1.default.deepEqual(launcherGroups_1.DEFAULT_GROUPS.map((g) => g.id), ['work', 'games', 'media']);
});
(0, node_test_1.default)('parseStoredGroups keeps good groups and drops bad and duplicate ones', () => {
    const raw = JSON.stringify([
        { id: 'a', name: '  Study  ' },
        { id: 'a', name: 'Duplicate' },
        { id: '', name: 'No id' },
        { id: 'b', name: '   ' },
        { id: 'c', name: 42 },
        'text',
        { id: 'd', name: 'x'.repeat(50) }
    ]);
    const groups = (0, launcherGroups_1.parseStoredGroups)(raw);
    strict_1.default.deepEqual(groups?.map((g) => g.id), ['a', 'd']);
    strict_1.default.equal(groups?.[0].name, 'Study');
    strict_1.default.equal(groups?.[1].name.length, launcherGroups_1.MAX_GROUP_NAME_LENGTH);
});
(0, node_test_1.default)('parseStoredGroups returns null for nothing usable', () => {
    strict_1.default.equal((0, launcherGroups_1.parseStoredGroups)('{oops'), null);
    strict_1.default.equal((0, launcherGroups_1.parseStoredGroups)('[]'), null);
    strict_1.default.equal((0, launcherGroups_1.parseStoredGroups)('{"a":1}'), null);
    strict_1.default.equal((0, launcherGroups_1.parseStoredGroups)('[{"id":1}]'), null);
});
(0, node_test_1.default)('group names are trimmed, bounded and unique ignoring case', () => {
    strict_1.default.deepEqual((0, launcherGroups_1.validateGroupName)('  Dev   tools ', launcherGroups_1.DEFAULT_GROUPS), {
        ok: true,
        name: 'Dev tools'
    });
    strict_1.default.equal((0, launcherGroups_1.validateGroupName)('   ', launcherGroups_1.DEFAULT_GROUPS).ok, false);
    strict_1.default.equal((0, launcherGroups_1.validateGroupName)('x'.repeat(launcherGroups_1.MAX_GROUP_NAME_LENGTH + 1), launcherGroups_1.DEFAULT_GROUPS).ok, false);
    strict_1.default.equal((0, launcherGroups_1.validateGroupName)('WORK', launcherGroups_1.DEFAULT_GROUPS).ok, false);
    strict_1.default.equal((0, launcherGroups_1.validateGroupName)('work', launcherGroups_1.DEFAULT_GROUPS, 'work').ok, true);
});
(0, node_test_1.default)('addGroup appends, refuses duplicates and caps the count', () => {
    const added = (0, launcherGroups_1.addGroup)(launcherGroups_1.DEFAULT_GROUPS, 'School', 'g1');
    strict_1.default.ok(added.ok);
    strict_1.default.equal(added.ok && added.groups.length, 4);
    strict_1.default.equal((0, launcherGroups_1.addGroup)(launcherGroups_1.DEFAULT_GROUPS, 'games', 'g2').ok, false);
    let groups = [...launcherGroups_1.DEFAULT_GROUPS];
    for (let i = groups.length; i < launcherGroups_1.MAX_GROUPS; i += 1) {
        groups = [...groups, { id: `x${i}`, name: `G${i}` }];
    }
    strict_1.default.equal((0, launcherGroups_1.addGroup)(groups, 'One more', 'z').ok, false);
});
(0, node_test_1.default)('renameGroup changes only the target and validates the name', () => {
    const renamed = (0, launcherGroups_1.renameGroup)(launcherGroups_1.DEFAULT_GROUPS, 'games', 'Play');
    strict_1.default.ok(renamed.ok);
    strict_1.default.deepEqual(renamed.ok && renamed.groups.map((g) => g.name), ['Work', 'Play', 'Media']);
    strict_1.default.equal((0, launcherGroups_1.renameGroup)(launcherGroups_1.DEFAULT_GROUPS, 'games', 'Work').ok, false);
    strict_1.default.equal((0, launcherGroups_1.renameGroup)(launcherGroups_1.DEFAULT_GROUPS, 'nope', 'X').ok, false);
});
(0, node_test_1.default)('removeGroup refuses to delete the last group or an unknown one', () => {
    const removed = (0, launcherGroups_1.removeGroup)(launcherGroups_1.DEFAULT_GROUPS, 'games');
    strict_1.default.ok(removed.ok);
    strict_1.default.deepEqual(removed.ok && removed.groups.map((g) => g.id), ['work', 'media']);
    strict_1.default.equal((0, launcherGroups_1.removeGroup)([{ id: 'only', name: 'Only' }], 'only').ok, false);
    strict_1.default.equal((0, launcherGroups_1.removeGroup)(launcherGroups_1.DEFAULT_GROUPS, 'nope').ok, false);
});
(0, node_test_1.default)('moveGroup reorders the tabs', () => {
    strict_1.default.deepEqual((0, launcherGroups_1.moveGroup)(launcherGroups_1.DEFAULT_GROUPS, 2, 0).map((g) => g.id), ['media', 'work', 'games']);
});
(0, node_test_1.default)('tiles in unknown groups show in the first group', () => {
    strict_1.default.equal((0, launcherGroups_1.groupIdForItem)(tile('a'), launcherGroups_1.DEFAULT_GROUPS), 'work');
    strict_1.default.equal((0, launcherGroups_1.groupIdForItem)(tile('a', 'gone'), launcherGroups_1.DEFAULT_GROUPS), 'work');
    strict_1.default.equal((0, launcherCategories_1.itemCategory)(tile('a', 'games'), launcherGroups_1.DEFAULT_GROUPS), 'games');
    const groups = [{ id: 'z', name: 'Z' }];
    strict_1.default.deepEqual((0, launcherCategories_1.filterByCategory)([tile('a', 'work'), tile('b', 'z')], 'z', groups).map((i) => i.id), ['a', 'b']);
});
(0, node_test_1.default)('deleting a group moves its tiles and leaves others alone', () => {
    const items = [tile('a', 'games'), tile('b', 'media'), tile('c')];
    const next = (0, launcherGroups_1.reassignItemsFromGroup)(items, 'games', 'work');
    strict_1.default.deepEqual(next.map((i) => i.category), ['work', 'media', undefined]);
    strict_1.default.equal(items[0].category, 'games');
});
(0, node_test_1.default)('saved tiles with a custom group id still load', () => {
    const raw = JSON.stringify([tile('a', 'my-group-1'), tile('b', '')]);
    strict_1.default.deepEqual((0, launcherItems_1.parseStoredItems)(raw)?.map((i) => i.id), ['a']);
});
