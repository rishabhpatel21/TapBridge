"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const systemActions_1 = require("../src/services/systemActions");
(0, node_test_1.default)('the phone and the PC server know the same system actions', () => {
    const serverSource = node_fs_1.default.readFileSync(node_path_1.default.join(__dirname, '../../../pc-client/src/systemActions.ts'), 'utf8');
    const block = serverSource.match(/SYSTEM_ACTIONS = \[([\s\S]*?)\] as const/);
    strict_1.default.ok(block, 'server action list not found');
    const serverActions = [...block[1].matchAll(/'([a-z_.]+)'/g)].map((m) => m[1]);
    strict_1.default.deepEqual([...systemActions_1.SYSTEM_ACTIONS], serverActions);
});
(0, node_test_1.default)('every action has a label and only lock and sleep count as power actions', () => {
    for (const action of systemActions_1.SYSTEM_ACTIONS)
        strict_1.default.ok(systemActions_1.SYSTEM_ACTION_LABELS[action].length > 0);
    strict_1.default.deepEqual(systemActions_1.SYSTEM_ACTIONS.filter(systemActions_1.isPowerAction), ['system.lock', 'system.sleep']);
});
(0, node_test_1.default)('parseEnabledActions keeps known actions, drops junk, and orders them', () => {
    strict_1.default.deepEqual((0, systemActions_1.parseEnabledActions)(['volume.up', 'media.next', 'rm -rf', 7, null]), [
        'media.next',
        'volume.up'
    ]);
    strict_1.default.deepEqual((0, systemActions_1.parseEnabledActions)('media.next'), []);
    strict_1.default.deepEqual((0, systemActions_1.parseEnabledActions)(undefined), []);
});
(0, node_test_1.default)('isSystemAction rejects look-alikes', () => {
    strict_1.default.equal((0, systemActions_1.isSystemAction)('media.next'), true);
    strict_1.default.equal((0, systemActions_1.isSystemAction)('media.next '), false);
    strict_1.default.equal((0, systemActions_1.isSystemAction)('system.shutdown'), false);
    strict_1.default.equal((0, systemActions_1.isSystemAction)(undefined), false);
});
