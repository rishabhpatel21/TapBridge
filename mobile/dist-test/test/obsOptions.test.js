"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const obsOptions_1 = require("../src/services/obsOptions");
(0, node_test_1.default)('the storage key is versioned', () => {
    strict_1.default.equal(obsOptions_1.OBS_OPTIONS_STORAGE_KEY, 'tapbridge_obs_options_v1');
});
(0, node_test_1.default)('nothing stored gives the defaults: screen kept on, nothing hidden', () => {
    strict_1.default.deepEqual((0, obsOptions_1.parseObsOptions)(null), { keepScreenOn: true, hiddenScenes: {} });
    strict_1.default.deepEqual((0, obsOptions_1.parseObsOptions)(undefined), obsOptions_1.DEFAULT_OBS_OPTIONS);
    strict_1.default.deepEqual((0, obsOptions_1.parseObsOptions)(''), obsOptions_1.DEFAULT_OBS_OPTIONS);
});
(0, node_test_1.default)('bad JSON and wrong types fall back to the defaults', () => {
    for (const raw of ['{', 'null', '[]', '5', '"text"', '{"keepScreenOn":"yes"}']) {
        strict_1.default.deepEqual((0, obsOptions_1.parseObsOptions)(raw), obsOptions_1.DEFAULT_OBS_OPTIONS, raw);
    }
    const mixed = (0, obsOptions_1.parseObsOptions)(JSON.stringify({
        keepScreenOn: false,
        hiddenScenes: { pc1: ['A', 5, null, '', 'A', 'B'], pc2: 'nope', '': ['X'], pc3: [] }
    }));
    strict_1.default.deepEqual(mixed, { keepScreenOn: false, hiddenScenes: { pc1: ['A', 'B'] } });
    strict_1.default.deepEqual((0, obsOptions_1.parseObsOptions)('{"hiddenScenes":[1]}'), obsOptions_1.DEFAULT_OBS_OPTIONS);
});
(0, node_test_1.default)('stored sizes are bounded', () => {
    const manyPcs = Object.fromEntries(Array.from({ length: obsOptions_1.MAX_STORED_PCS + 20 }, (_, i) => [`pc${i}`, ['A']]));
    strict_1.default.equal(Object.keys((0, obsOptions_1.parseObsOptions)(JSON.stringify({ hiddenScenes: manyPcs })).hiddenScenes).length, obsOptions_1.MAX_STORED_PCS);
    const manyScenes = Array.from({ length: obsOptions_1.MAX_HIDDEN_SCENES_PER_PC + 50 }, (_, i) => `S${i}`);
    strict_1.default.equal((0, obsOptions_1.parseObsOptions)(JSON.stringify({ hiddenScenes: { pc: manyScenes } })).hiddenScenes.pc.length, obsOptions_1.MAX_HIDDEN_SCENES_PER_PC);
    const longName = 'x'.repeat(obsOptions_1.MAX_SCENE_NAME_LENGTH + 1);
    strict_1.default.deepEqual((0, obsOptions_1.parseObsOptions)(JSON.stringify({ hiddenScenes: { pc: [longName, 'ok'] } })).hiddenScenes, { pc: ['ok'] });
});
(0, node_test_1.default)('options survive a round trip through storage', () => {
    const options = (0, obsOptions_1.withSceneHidden)((0, obsOptions_1.withKeepScreenOn)(obsOptions_1.DEFAULT_OBS_OPTIONS, false), 'pc1', 'Break', true);
    strict_1.default.deepEqual((0, obsOptions_1.parseObsOptions)((0, obsOptions_1.serializeObsOptions)(options)), options);
});
(0, node_test_1.default)('hiding a scene on one PC does not touch another PC', () => {
    let options = (0, obsOptions_1.withSceneHidden)(obsOptions_1.DEFAULT_OBS_OPTIONS, 'pc1', 'Break', true);
    options = (0, obsOptions_1.withSceneHidden)(options, 'pc2', 'Game', true);
    strict_1.default.deepEqual((0, obsOptions_1.hiddenScenesFor)(options, 'pc1'), ['Break']);
    strict_1.default.deepEqual((0, obsOptions_1.hiddenScenesFor)(options, 'pc2'), ['Game']);
    strict_1.default.deepEqual((0, obsOptions_1.hiddenScenesFor)(options, 'pc3'), []);
    strict_1.default.deepEqual((0, obsOptions_1.hiddenScenesFor)(options, null), []);
    options = (0, obsOptions_1.withSceneHidden)(options, 'pc1', 'Break', false);
    strict_1.default.deepEqual((0, obsOptions_1.hiddenScenesFor)(options, 'pc1'), []);
    strict_1.default.deepEqual((0, obsOptions_1.hiddenScenesFor)(options, 'pc2'), ['Game']);
    strict_1.default.equal('pc1' in options.hiddenScenes, false);
});
(0, node_test_1.default)('hiding twice or showing a shown scene changes nothing', () => {
    const hidden = (0, obsOptions_1.withSceneHidden)(obsOptions_1.DEFAULT_OBS_OPTIONS, 'pc1', 'Break', true);
    strict_1.default.equal((0, obsOptions_1.withSceneHidden)(hidden, 'pc1', 'Break', true), hidden);
    strict_1.default.equal((0, obsOptions_1.withSceneHidden)(hidden, 'pc1', 'Other', false), hidden);
    strict_1.default.equal((0, obsOptions_1.withSceneHidden)(hidden, '', 'Break', true), hidden);
    strict_1.default.equal((0, obsOptions_1.withKeepScreenOn)(obsOptions_1.DEFAULT_OBS_OPTIONS, true), obsOptions_1.DEFAULT_OBS_OPTIONS);
});
(0, node_test_1.default)('visibleScenes leaves out hidden ones, keeps the order, and always shows the one on air', () => {
    const scenes = ['Intro', 'Game', 'Break', 'End'];
    strict_1.default.deepEqual((0, obsOptions_1.visibleScenes)(scenes, [], 'Game'), scenes);
    strict_1.default.deepEqual((0, obsOptions_1.visibleScenes)(scenes, undefined, 'Game'), scenes);
    strict_1.default.deepEqual((0, obsOptions_1.visibleScenes)(scenes, ['Break', 'End'], 'Game'), ['Intro', 'Game']);
    strict_1.default.deepEqual((0, obsOptions_1.visibleScenes)(scenes, ['Game', 'Break'], 'Game'), ['Intro', 'Game', 'End']);
    strict_1.default.deepEqual((0, obsOptions_1.visibleScenes)(scenes, ['Intro', 'Game', 'Break', 'End'], 'Game'), ['Game']);
    strict_1.default.deepEqual((0, obsOptions_1.visibleScenes)(scenes, ['Intro', 'Game', 'Break', 'End'], ''), []);
    strict_1.default.deepEqual((0, obsOptions_1.visibleScenes)([], ['A'], 'A'), []);
    strict_1.default.equal((0, obsOptions_1.visibleScenes)(scenes, [], 'Game') === scenes, false);
});
(0, node_test_1.default)('only an empty list of scenes that exist counts as all hidden', () => {
    strict_1.default.equal((0, obsOptions_1.allScenesHidden)(['A', 'B'], []), true);
    strict_1.default.equal((0, obsOptions_1.allScenesHidden)(['A', 'B'], ['A']), false);
    strict_1.default.equal((0, obsOptions_1.allScenesHidden)([], []), false);
});
(0, node_test_1.default)('the screen is kept on only while the panel is open, the app is in front and it is allowed', () => {
    const base = { panelOpen: true, appActive: true, enabled: true };
    strict_1.default.equal((0, obsOptions_1.shouldKeepAwake)(base), true);
    strict_1.default.equal((0, obsOptions_1.shouldKeepAwake)({ ...base, panelOpen: false }), false);
    strict_1.default.equal((0, obsOptions_1.shouldKeepAwake)({ ...base, appActive: false }), false);
    strict_1.default.equal((0, obsOptions_1.shouldKeepAwake)({ ...base, enabled: false }), false);
});
