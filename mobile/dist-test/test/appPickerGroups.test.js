"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const appPickerGroups_1 = require("../src/services/appPickerGroups");
const launcherGroups_1 = require("../src/services/launcherGroups");
const tile = (id, category) => ({
    id,
    name: id,
    kind: 'app',
    target: id,
    icon: { set: 'Ionicons', name: 'apps', color: '#fff' },
    category
});
(0, node_test_1.default)('added apps map to the group they show in', () => {
    strict_1.default.deepEqual((0, appPickerGroups_1.groupIdsByItem)([tile('a', 'games'), tile('b'), tile('c', 'gone')], launcherGroups_1.DEFAULT_GROUPS), {
        a: 'games',
        b: 'work',
        c: 'work'
    });
});
(0, node_test_1.default)('group names resolve and unknown ids give an empty label', () => {
    strict_1.default.equal((0, appPickerGroups_1.groupName)(launcherGroups_1.DEFAULT_GROUPS, 'media'), 'Media');
    strict_1.default.equal((0, appPickerGroups_1.groupName)(launcherGroups_1.DEFAULT_GROUPS, 'nope'), '');
    strict_1.default.equal((0, appPickerGroups_1.groupName)(launcherGroups_1.DEFAULT_GROUPS, undefined), '');
});
(0, node_test_1.default)('the target group falls back to the first when the choice is gone', () => {
    strict_1.default.equal((0, appPickerGroups_1.resolveTargetGroup)(launcherGroups_1.DEFAULT_GROUPS, 'games'), 'games');
    strict_1.default.equal((0, appPickerGroups_1.resolveTargetGroup)(launcherGroups_1.DEFAULT_GROUPS, 'deleted'), 'work');
    strict_1.default.equal((0, appPickerGroups_1.resolveTargetGroup)(launcherGroups_1.DEFAULT_GROUPS, null), 'work');
    strict_1.default.equal((0, appPickerGroups_1.resolveTargetGroup)([], 'x'), '');
});
