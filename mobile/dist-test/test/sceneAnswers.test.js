"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const sceneAnswers_1 = require("../src/services/sceneAnswers");
const launchNotice_1 = require("../src/services/launchNotice");
const scenes_1 = require("../src/services/scenes");
const item = (id, name = id) => ({
    id,
    name,
    kind: 'app',
    target: id,
    icon: { set: 'Ionicons', name: 'apps', color: '#fff' }
});
const answer = (seq, requestId, outcome) => ({
    seq,
    requestId,
    outcome
});
(0, node_test_1.default)('answers get rising sequence numbers and only the newest are kept', () => {
    let answers = [];
    for (let i = 0; i < sceneAnswers_1.MAX_LAUNCH_ANSWERS + 5; i += 1) {
        answers = (0, sceneAnswers_1.addLaunchAnswer)(answers, `r${i}`, 'accepted');
    }
    strict_1.default.equal(answers.length, sceneAnswers_1.MAX_LAUNCH_ANSWERS);
    strict_1.default.equal(answers[answers.length - 1].seq, sceneAnswers_1.MAX_LAUNCH_ANSWERS + 5);
    strict_1.default.equal(answers[0].requestId, 'r5');
});
(0, node_test_1.default)('only failed answers for this scene count as refused', () => {
    const requestItems = new Map([
        ['r1', 'a'],
        ['r2', 'b'],
        ['r3', 'c']
    ]);
    const answers = [
        answer(1, 'r1', 'accepted'),
        answer(2, 'r2', 'failed'),
        answer(3, 'other', 'failed')
    ];
    strict_1.default.deepEqual([...(0, sceneAnswers_1.refusedTileIds)(answers, requestItems)], ['b']);
});
(0, node_test_1.default)('no answers and no refusals change nothing', () => {
    const result = { launched: ['a', 'b'], failed: [] };
    strict_1.default.equal((0, sceneAnswers_1.applyRefusals)(result, new Set()), result);
    strict_1.default.deepEqual([...(0, sceneAnswers_1.refusedTileIds)([], new Map([['r1', 'a']]))], []);
});
(0, node_test_1.default)('a refused tile moves from launched to failed and keeps the order', () => {
    const result = (0, sceneAnswers_1.applyRefusals)({ launched: ['a', 'b', 'c'], failed: ['d'] }, new Set(['b', 'c']));
    strict_1.default.deepEqual(result, { launched: ['a'], failed: ['d', 'b', 'c'] });
});
(0, node_test_1.default)('a scene where the PC refused a tile reads as a warning that names it', () => {
    const items = [item('a', 'Spotify'), item('b', 'Discord')];
    const result = (0, sceneAnswers_1.applyRefusals)({ launched: ['a', 'b'], failed: [] }, new Set(['b']));
    strict_1.default.equal((0, scenes_1.sceneResultMessage)(result, items, 2), 'Launched 1 of 2. Failed: Discord');
    strict_1.default.equal((0, launchNotice_1.sceneNoticeTone)(result, 2), 'warning');
});
