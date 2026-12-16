"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const defaultItems_1 = require("../src/data/defaultItems");
const launcherItems_1 = require("../src/services/launcherItems");
const pairingSteps_1 = require("../src/services/pairingSteps");
const relativeTime_1 = require("../src/services/relativeTime");
const website_1 = require("../src/utils/website");
const item = (id, name = id) => ({
    id,
    name,
    kind: 'app',
    target: id,
    icon: { set: 'Ionicons', name: 'apps', color: '#fff' }
});
(0, node_test_1.default)('the bundled default tiles are all valid with unique ids', () => {
    strict_1.default.ok(defaultItems_1.defaultItems.every(launcherItems_1.isLauncherItem));
    strict_1.default.equal(new Set(defaultItems_1.defaultItems.map((i) => i.id)).size, defaultItems_1.defaultItems.length);
});
(0, node_test_1.default)('parseStoredItems round-trips a saved list', () => {
    const saved = [item('a'), { ...item('b'), kind: 'website', category: 'media' }];
    strict_1.default.deepEqual((0, launcherItems_1.parseStoredItems)(JSON.stringify(saved)), saved);
});
(0, node_test_1.default)('parseStoredItems keeps an intentionally empty list', () => {
    strict_1.default.deepEqual((0, launcherItems_1.parseStoredItems)('[]'), []);
});
(0, node_test_1.default)('parseStoredItems rejects corrupt or wrongly shaped storage', () => {
    strict_1.default.equal((0, launcherItems_1.parseStoredItems)('{oops'), null);
    strict_1.default.equal((0, launcherItems_1.parseStoredItems)('{"a":1}'), null);
    strict_1.default.equal((0, launcherItems_1.parseStoredItems)('"text"'), null);
    strict_1.default.equal((0, launcherItems_1.parseStoredItems)('[1,"x",null]'), null);
});
(0, node_test_1.default)('parseStoredItems drops bad and duplicate entries but keeps good ones', () => {
    const raw = JSON.stringify([
        item('a'),
        { ...item('b'), kind: 'shell' },
        { ...item('c'), icon: 'nope' },
        { ...item('d'), category: 'secret' },
        { ...item('e'), icon: { set: 'Evil', name: 'x', color: '#000' } },
        item('a', 'duplicate'),
        item('f')
    ]);
    strict_1.default.deepEqual((0, launcherItems_1.parseStoredItems)(raw)?.map((i) => i.id), ['a', 'f']);
});
(0, node_test_1.default)('image icons need a uri', () => {
    strict_1.default.equal((0, launcherItems_1.isLauncherItem)({ ...item('a'), icon: { type: 'image', uri: '' } }), false);
    strict_1.default.equal((0, launcherItems_1.isLauncherItem)({ ...item('a'), icon: { type: 'image', uri: 'https://x/y.png' } }), true);
});
(0, node_test_1.default)('upsert adds new items and replaces existing ones in place', () => {
    const list = [item('a'), item('b')];
    strict_1.default.deepEqual((0, launcherItems_1.upsertLauncherItem)(list, item('c')).map((i) => i.id), ['a', 'b', 'c']);
    const replaced = (0, launcherItems_1.upsertLauncherItem)(list, item('a', 'Renamed'));
    strict_1.default.deepEqual(replaced.map((i) => i.name), ['Renamed', 'b']);
    strict_1.default.equal(list[0].name, 'a');
});
(0, node_test_1.default)('update ignores unknown ids and remove deletes only the match', () => {
    const list = [item('a'), item('b')];
    strict_1.default.deepEqual((0, launcherItems_1.updateLauncherItem)(list, item('zzz')), list);
    strict_1.default.deepEqual((0, launcherItems_1.removeLauncherItem)(list, 'a').map((i) => i.id), ['b']);
    strict_1.default.deepEqual((0, launcherItems_1.removeLauncherItem)(list, 'missing'), list);
});
(0, node_test_1.default)('pairing steps: only the four failure states are terminal failures', () => {
    const failures = ['rejected', 'expired', 'cancelled', 'failed'];
    for (const step of failures)
        strict_1.default.equal((0, pairingSteps_1.isTerminalFailure)(step), true);
    for (const step of [
        'connecting',
        'waiting_approval',
        'done'
    ]) {
        strict_1.default.equal((0, pairingSteps_1.isTerminalFailure)(step), false);
    }
});
(0, node_test_1.default)('formatPairedAt handles missing and invalid timestamps', () => {
    strict_1.default.equal((0, relativeTime_1.formatPairedAt)(null), 'Never connected');
    strict_1.default.equal((0, relativeTime_1.formatPairedAt)(0), 'Never connected');
    strict_1.default.equal((0, relativeTime_1.formatPairedAt)(Number.MAX_SAFE_INTEGER), 'Paired');
    strict_1.default.equal((0, relativeTime_1.formatPairedAt)(1_700_000_000_000), new Date(1_700_000_000_000).toLocaleString());
});
(0, node_test_1.default)('website helpers normalize input and build a favicon icon', () => {
    strict_1.default.equal((0, website_1.normalizeUrl)('  '), null);
    strict_1.default.equal((0, website_1.normalizeUrl)('example.com')?.href, 'https://example.com/');
    strict_1.default.equal((0, website_1.normalizeUrl)('http://example.com/a')?.href, 'http://example.com/a');
    strict_1.default.equal((0, website_1.getWebsiteFaviconUri)(''), null);
    strict_1.default.match((0, website_1.getWebsiteFaviconUri)('example.com') ?? '', /domain_url=https%3A%2F%2Fexample\.com%2F/);
    strict_1.default.equal((0, website_1.buildWebsiteIcon)('')?.type, undefined);
    strict_1.default.equal((0, website_1.buildWebsiteIcon)('example.com')?.type, 'image');
});
