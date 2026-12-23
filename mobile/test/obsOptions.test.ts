import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_OBS_OPTIONS,
  MAX_HIDDEN_SCENES_PER_PC,
  MAX_SCENE_NAME_LENGTH,
  MAX_STORED_PCS,
  OBS_OPTIONS_STORAGE_KEY,
  allScenesHidden,
  hiddenScenesFor,
  parseObsOptions,
  serializeObsOptions,
  shouldKeepAwake,
  visibleScenes,
  withKeepScreenOn,
  withSceneHidden
} from '../src/services/obsOptions';

test('the storage key is versioned', () => {
  assert.equal(OBS_OPTIONS_STORAGE_KEY, 'tapbridge_obs_options_v1');
});

test('nothing stored gives the defaults: screen kept on, nothing hidden', () => {
  assert.deepEqual(parseObsOptions(null), { keepScreenOn: true, hiddenScenes: {} });
  assert.deepEqual(parseObsOptions(undefined), DEFAULT_OBS_OPTIONS);
  assert.deepEqual(parseObsOptions(''), DEFAULT_OBS_OPTIONS);
});

test('bad JSON and wrong types fall back to the defaults', () => {
  for (const raw of ['{', 'null', '[]', '5', '"text"', '{"keepScreenOn":"yes"}']) {
    assert.deepEqual(parseObsOptions(raw), DEFAULT_OBS_OPTIONS, raw);
  }
  const mixed = parseObsOptions(
    JSON.stringify({
      keepScreenOn: false,
      hiddenScenes: { pc1: ['A', 5, null, '', 'A', 'B'], pc2: 'nope', '': ['X'], pc3: [] }
    })
  );
  assert.deepEqual(mixed, { keepScreenOn: false, hiddenScenes: { pc1: ['A', 'B'] } });
  assert.deepEqual(parseObsOptions('{"hiddenScenes":[1]}'), DEFAULT_OBS_OPTIONS);
});

test('stored sizes are bounded', () => {
  const manyPcs = Object.fromEntries(
    Array.from({ length: MAX_STORED_PCS + 20 }, (_, i) => [`pc${i}`, ['A']])
  );
  assert.equal(
    Object.keys(parseObsOptions(JSON.stringify({ hiddenScenes: manyPcs })).hiddenScenes).length,
    MAX_STORED_PCS
  );
  const manyScenes = Array.from({ length: MAX_HIDDEN_SCENES_PER_PC + 50 }, (_, i) => `S${i}`);
  assert.equal(
    parseObsOptions(JSON.stringify({ hiddenScenes: { pc: manyScenes } })).hiddenScenes.pc.length,
    MAX_HIDDEN_SCENES_PER_PC
  );
  const longName = 'x'.repeat(MAX_SCENE_NAME_LENGTH + 1);
  assert.deepEqual(
    parseObsOptions(JSON.stringify({ hiddenScenes: { pc: [longName, 'ok'] } })).hiddenScenes,
    { pc: ['ok'] }
  );
});

test('options survive a round trip through storage', () => {
  const options = withSceneHidden(
    withKeepScreenOn(DEFAULT_OBS_OPTIONS, false),
    'pc1',
    'Break',
    true
  );
  assert.deepEqual(parseObsOptions(serializeObsOptions(options)), options);
});

test('hiding a scene on one PC does not touch another PC', () => {
  let options = withSceneHidden(DEFAULT_OBS_OPTIONS, 'pc1', 'Break', true);
  options = withSceneHidden(options, 'pc2', 'Game', true);
  assert.deepEqual(hiddenScenesFor(options, 'pc1'), ['Break']);
  assert.deepEqual(hiddenScenesFor(options, 'pc2'), ['Game']);
  assert.deepEqual(hiddenScenesFor(options, 'pc3'), []);
  assert.deepEqual(hiddenScenesFor(options, null), []);
  options = withSceneHidden(options, 'pc1', 'Break', false);
  assert.deepEqual(hiddenScenesFor(options, 'pc1'), []);
  assert.deepEqual(hiddenScenesFor(options, 'pc2'), ['Game']);
  assert.equal('pc1' in options.hiddenScenes, false);
});

test('hiding twice or showing a shown scene changes nothing', () => {
  const hidden = withSceneHidden(DEFAULT_OBS_OPTIONS, 'pc1', 'Break', true);
  assert.equal(withSceneHidden(hidden, 'pc1', 'Break', true), hidden);
  assert.equal(withSceneHidden(hidden, 'pc1', 'Other', false), hidden);
  assert.equal(withSceneHidden(hidden, '', 'Break', true), hidden);
  assert.equal(withKeepScreenOn(DEFAULT_OBS_OPTIONS, true), DEFAULT_OBS_OPTIONS);
});

test('visibleScenes leaves out hidden ones, keeps the order, and always shows the one on air', () => {
  const scenes = ['Intro', 'Game', 'Break', 'End'];
  assert.deepEqual(visibleScenes(scenes, [], 'Game'), scenes);
  assert.deepEqual(visibleScenes(scenes, undefined, 'Game'), scenes);
  assert.deepEqual(visibleScenes(scenes, ['Break', 'End'], 'Game'), ['Intro', 'Game']);
  assert.deepEqual(visibleScenes(scenes, ['Game', 'Break'], 'Game'), ['Intro', 'Game', 'End']);
  assert.deepEqual(visibleScenes(scenes, ['Intro', 'Game', 'Break', 'End'], 'Game'), ['Game']);
  assert.deepEqual(visibleScenes(scenes, ['Intro', 'Game', 'Break', 'End'], ''), []);
  assert.deepEqual(visibleScenes([], ['A'], 'A'), []);
  assert.equal(visibleScenes(scenes, [], 'Game') === scenes, false);
});

test('only an empty list of scenes that exist counts as all hidden', () => {
  assert.equal(allScenesHidden(['A', 'B'], []), true);
  assert.equal(allScenesHidden(['A', 'B'], ['A']), false);
  assert.equal(allScenesHidden([], []), false);
});

test('the screen is kept on only while the panel is open, the app is in front and it is allowed', () => {
  const base = { panelOpen: true, appActive: true, enabled: true };
  assert.equal(shouldKeepAwake(base), true);
  assert.equal(shouldKeepAwake({ ...base, panelOpen: false }), false);
  assert.equal(shouldKeepAwake({ ...base, appActive: false }), false);
  assert.equal(shouldKeepAwake({ ...base, enabled: false }), false);
});
