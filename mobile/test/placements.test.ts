import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptPlaceResult,
  canOfferPlacing,
  launchPlace,
  missingScreens,
  parsePlaceResult,
  parsePlacement,
  parsePlacements,
  placeNotice,
  placeResultsOpen,
  refreshPlacements,
  screenNumberOf,
  startPlaceRun,
  withPlacement,
  type ScenePlacement,
  type ScenePlacements
} from '../src/services/placements';
import {
  parseStoredScenes,
  removeItemFromScenes,
  updateScene,
  validateScene,
  type Scene
} from '../src/services/scenes';
import { parseManage } from '../src/services/runningApps';
import { INITIAL_CONTROLS_STATE, reduceControlsMessage } from '../src/services/controlsState';
import type { Screen } from '../src/types/ws';

const A = 'scr:0123456789abcdef';
const B = 'scr:fedcba9876543210';
const C = 'scr:aaaaaaaaaaaaaaaa';
const place = (screenId = A, extra: Partial<ScenePlacement> = {}): ScenePlacement => ({
  screenId,
  layout: 'left',
  number: 2,
  width: 1920,
  height: 1080,
  ...extra
});
const screen = (id: string, number: number, extra: Partial<Screen> = {}): Screen => ({
  id,
  number,
  main: number === 1,
  x: (number - 1) * 1920,
  y: 0,
  width: 1920,
  height: 1080,
  ...extra
});
const base = { id: 's', name: 'Stream', itemIds: ['a', 'b'], delayMs: 0 };

test('a scene without placements loads exactly as before, with no empty object added', () => {
  const scene = validateScene(base);
  assert.deepEqual(scene, base);
  assert.equal('placements' in scene, false);
  assert.deepEqual(validateScene({ ...base, placements: {} }), base);
  assert.deepEqual(validateScene({ ...base, placements: 'x' }), base);
  assert.equal(parseStoredScenes(JSON.stringify([base]))[0].placements, undefined);
});

test('bad placements are dropped one by one and never make a scene invalid', () => {
  const placements = {
    pc1: {
      a: place(A),
      b: { ...place(B), layout: 'middle' },
      c: place(C)
    },
    pc2: { a: { ...place(A), number: 9 } },
    pc3: 'nope'
  };
  const scene = validateScene({ ...base, itemIds: ['a', 'b', 'c'], placements });
  assert.deepEqual(Object.keys(scene.placements ?? {}), ['pc1']);
  assert.deepEqual(Object.keys(scene.placements?.pc1 ?? {}).sort(), ['a', 'c']);
});

test('placement fields are checked strictly', () => {
  assert.ok(parsePlacement(place()));
  for (const bad of [
    { ...place(), screenId: 'scr:short' },
    { ...place(), screenId: 'scr:0123456789ABCDEF' },
    { ...place(), screenId: 'x' + A },
    { ...place(), layout: 'LEFT' },
    { ...place(), number: 0 },
    { ...place(), number: 9 },
    { ...place(), number: 1.5 },
    { ...place(), width: 0 },
    { ...place(), height: 100_001 },
    { ...place(), width: '1920' },
    null,
    []
  ]) {
    assert.equal(parsePlacement(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(parsePlacement({ ...place(), extra: 1 }), place());
});

test('keys are limited: ten PCs, 128 characters, and no prototype keys', () => {
  const many: Record<string, unknown> = {};
  for (let i = 0; i < 12; i += 1) many[`pc${i}`] = { a: place() };
  assert.equal(Object.keys(parsePlacements(many, ['a']) ?? {}).length, 10);
  assert.equal(parsePlacements({ ['p'.repeat(129)]: { a: place() } }, ['a']), undefined);
  const evil = JSON.parse(
    '{"__proto__":{"a":{"screenId":"scr:0123456789abcdef","layout":"left","number":1,"width":1,"height":1}},"constructor":{"a":{}},"pc":{"__proto__":{},"prototype":{},"a":{"screenId":"scr:0123456789abcdef","layout":"left","number":1,"width":1,"height":1}}}'
  );
  const parsed = parsePlacements(evil, ['a', '__proto__', 'prototype']);
  assert.deepEqual(Object.keys(parsed ?? {}), ['pc']);
  assert.deepEqual(Object.keys(parsed?.pc ?? {}), ['a']);
  assert.equal(({} as Record<string, unknown>).a, undefined);
});

test('a placement whose tile is gone is dropped, also when a tile is removed', () => {
  const scene = validateScene({
    ...base,
    placements: { pc1: { a: place(), b: place(B), gone: place(C) } }
  });
  assert.deepEqual(Object.keys(scene.placements?.pc1 ?? {}).sort(), ['a', 'b']);
  const after = removeItemFromScenes([scene], 'a');
  assert.deepEqual(Object.keys(after[0].placements?.pc1 ?? {}), ['b']);
  const last = removeItemFromScenes([{ ...scene, itemIds: ['a', 'b'] }], 'b');
  assert.equal(last[0].placements?.pc1.b, undefined);
  const noneLeft = removeItemFromScenes(
    [{ ...base, itemIds: ['a', 'b'], placements: { pc1: { a: place() } } }],
    'a'
  );
  assert.equal('placements' in noneLeft[0], false);
  const untouched = removeItemFromScenes([scene], 'zzz');
  assert.equal(untouched[0], scene);
});

test('unpicking a tile in the editor draft drops its placement when the scene is saved', () => {
  const scene: Scene = validateScene({ ...base, placements: { pc1: { a: place(), b: place(B) } } });
  const result = updateScene([scene], 's', {
    name: 'Stream',
    itemIds: ['b'],
    delayMs: 0,
    placements: scene.placements
  });
  assert.ok(result.ok);
  if (result.ok) assert.deepEqual(Object.keys(result.scenes[0].placements?.pc1 ?? {}), ['b']);
});

test('two PCs keep separate choices', () => {
  let placements: ScenePlacements | undefined;
  placements = withPlacement(placements, 'pc1', 'a', place(A));
  placements = withPlacement(placements, 'pc2', 'a', place(B));
  assert.equal(placements?.pc1.a.screenId, A);
  assert.equal(placements?.pc2.a.screenId, B);
  placements = withPlacement(placements, 'pc1', 'a', null);
  assert.deepEqual(Object.keys(placements ?? {}), ['pc2']);
  assert.equal(withPlacement(placements, 'pc2', 'a', null), undefined);
  assert.equal(
    launchPlace(placements, 'pc1', 'a', { move: true }),
    undefined,
    'pc1 has no choice any more'
  );
  assert.deepEqual(launchPlace(placements, 'pc2', 'a', { move: true }), {
    screenId: B,
    layout: 'left'
  });
});

test('place is sent only when the PC said move, true or false', () => {
  const placements = withPlacement(undefined, 'pc', 'a', place(A));
  assert.equal(canOfferPlacing(null), false);
  assert.equal(canOfferPlacing({}), false);
  assert.equal(canOfferPlacing({ move: false }), true);
  assert.equal(launchPlace(placements, 'pc', 'a', null), undefined);
  assert.equal(launchPlace(placements, 'pc', 'a', {}), undefined);
  assert.ok(launchPlace(placements, 'pc', 'a', { move: false }));
  assert.equal(launchPlace(placements, null, 'a', { move: true }), undefined);
  assert.equal(launchPlace(placements, 'pc', 'b', { move: true }), undefined);
});

test('missing screens: remembered number, next free number on a clash, none without a list', () => {
  const scenes = [
    { placements: { pc: { a: place(C, { number: 3 }), b: place(B, { number: 2 }) } } }
  ];
  const connected = [screen(A, 1), screen(B, 2)];
  assert.deepEqual(missingScreens(scenes, 'pc', connected), [
    { id: C, number: 3, width: 1920, height: 1080 }
  ]);
  // A connected screen now has number 3: the missing one takes the next free number.
  const clash = [screen(A, 1), screen(B, 3)];
  assert.deepEqual(
    missingScreens([{ placements: { pc: { a: place(C, { number: 3 }) } } }], 'pc', clash).map(
      (m) => m.number
    ),
    [4]
  );
  assert.deepEqual(missingScreens(scenes, 'pc', null), []);
  assert.deepEqual(missingScreens(scenes, 'pc', []), []);
  assert.deepEqual(missingScreens(scenes, null, connected), []);
  assert.deepEqual(missingScreens(scenes, 'other', connected), []);
  assert.equal(screenNumberOf(C, connected, missingScreens(scenes, 'pc', connected)), 3);
  assert.equal(screenNumberOf(B, connected, []), 2);
});

test('two missing screens with the same remembered number get different numbers', () => {
  const scenes = [
    { placements: { pc: { a: place(B, { number: 2 }), b: place(C, { number: 2 }) } } }
  ];
  const numbers = missingScreens(scenes, 'pc', [screen(A, 1)]).map((m) => m.number);
  assert.deepEqual(numbers, [2, 3]);
});

test('refreshing numbers returns the same object when nothing changed', () => {
  const placements: ScenePlacements = { pc: { a: place(A, { number: 2 }) } };
  const same = refreshPlacements(placements, 'pc', [screen(A, 2)]);
  assert.equal(same, placements);
  assert.equal(refreshPlacements(placements, 'pc', []), placements);
  assert.equal(refreshPlacements(placements, 'other', [screen(A, 1)]), placements);
  const changed = refreshPlacements(placements, 'pc', [screen(A, 1, { width: 2560 })]);
  assert.notEqual(changed, placements);
  assert.equal(changed?.pc.a.number, 1);
  assert.equal(changed?.pc.a.width, 2560);
  assert.equal(placements.pc.a.number, 2);
});

test('place.result is parsed strictly and its message is cut', () => {
  assert.deepEqual(parsePlaceResult({ id: 'a', ok: true, message: 'Moved.' }), {
    id: 'a',
    ok: true,
    message: 'Moved.'
  });
  assert.equal(parsePlaceResult({ id: 'a', ok: false, code: 'weird', message: 'x' }), null);
  assert.equal(parsePlaceResult({ id: '', ok: true, message: 'x' }), null);
  assert.equal(parsePlaceResult({ id: 'a', ok: 'yes', message: 'x' }), null);
  assert.equal(parsePlaceResult({ id: 'a', ok: true }), null);
  assert.equal(parsePlaceResult(null), null);
  assert.equal(
    parsePlaceResult({ id: 'a', ok: true, message: 'm'.repeat(500) })?.message.length,
    200
  );
});

test('manage keeps move and the controls state learns it and the place result', () => {
  assert.deepEqual(parseManage({ close: false, screens: true, move: false }), {
    close: false,
    screens: true,
    move: false
  });
  assert.deepEqual(parseManage({ close: true }), { close: true });
  const learned = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'running',
    payload: { ids: [], manage: { close: false, screens: true, move: true } }
  });
  assert.equal(learned.runningManage?.move, true);
  const listed = reduceControlsMessage(learned, {
    type: 'running.apps',
    payload: { apps: [], close: false }
  });
  assert.equal(listed.runningManage?.move, true, 'a list without move keeps what was known');
  const off = reduceControlsMessage(listed, {
    type: 'running.apps',
    payload: { apps: [], close: false, move: false }
  });
  assert.equal(off.runningManage?.move, false);
  const result = reduceControlsMessage(off, {
    type: 'place.result',
    payload: { id: 'a', ok: false, code: 'failed', message: 'x' }
  });
  assert.equal(result.placeResults[0].info.id, 'a');
  assert.equal(
    reduceControlsMessage(off, { type: 'place.result', payload: { id: 'a' } as never }).placeResults
      .length,
    0
  );
});

const entry = (name: string, missingNumber: number | null = null) => ({ name, missingNumber });
const run = (...names: [string, string, number | null][]) =>
  startPlaceRun(new Map(names.map(([id, name, n]) => [id, entry(name, n)])));
const give = (r: ReturnType<typeof run>, id: string, code: string | undefined, ok = false) => {
  const next = acceptPlaceResult(r, {
    id,
    ok,
    ...(code ? { code: code as never } : {}),
    message: 'm'
  });
  assert.ok(next);
  return next;
};

test('notice texts: missing screen, one app and several', () => {
  let r = run(['o', 'OBS Studio', 3], ['d', 'Discord', 3]);
  r = give(r, 'o', 'screen_missing', true);
  assert.equal(
    placeNotice('Launched 4 of 4', r, 1),
    "Launched 4 of 4. Screen 3 isn't connected, OBS Studio opened on Screen 1"
  );
  r = give(r, 'd', 'screen_missing', true);
  assert.equal(
    placeNotice('Launched 4 of 4', r, 1),
    "Launched 4 of 4. Screen 3 isn't connected, OBS Studio and 1 more opened on Screen 1"
  );
  const two = give(
    give(run(['o', 'OBS', 3], ['d', 'Discord', 4]), 'o', 'screen_missing', true),
    'd',
    'screen_missing',
    true
  );
  assert.match(
    placeNotice('x', two, 1),
    /^x\. Screens 3 and 4 aren't connected, OBS and 1 more opened on Screen 1$/
  );
});

test('notice texts: moving off once, full screen, could not move, and their order', () => {
  let r = run(
    ['a', 'A', null],
    ['b', 'B', null],
    ['c', 'C', null],
    ['d', 'D', null],
    ['e', 'E', null]
  );
  r = give(r, 'a', 'failed');
  r = give(r, 'b', 'moving_off');
  r = give(r, 'c', 'fullscreen');
  r = give(r, 'd', 'moving_off');
  r = give(r, 'e', 'screen_missing', true);
  assert.equal(
    placeNotice('Launched 5 of 5', r, 2),
    "Launched 5 of 5. E opened on Screen 2. Moving windows is off on your PC. C is full screen and was left where it is. Couldn't move A"
  );
  const failures = give(
    give(run(['a', 'Discord', null], ['b', 'Spotify', null]), 'a', 'no_window'),
    'b',
    'blocked'
  );
  assert.equal(placeNotice('L', failures, 1), "L. Couldn't move Discord and 1 more");
  const full = give(
    give(run(['a', 'A', null], ['b', 'B', null]), 'a', 'fullscreen'),
    'b',
    'fullscreen'
  );
  assert.equal(
    placeNotice('L', full, 1),
    'L. A and 1 more are full screen and were left where they are'
  );
  const fine = give(run(['a', 'A', null]), 'a', undefined, true);
  assert.equal(placeNotice('Launched 1 of 1', fine, 1), 'Launched 1 of 1');
});

test('late, foreign and repeated results are ignored', () => {
  const r = run(['a', 'A', null]);
  assert.equal(acceptPlaceResult(r, { id: 'zzz', ok: false, code: 'failed', message: 'x' }), null);
  const done = give(r, 'a', 'failed');
  assert.equal(acceptPlaceResult(done, { id: 'a', ok: false, code: 'failed', message: 'x' }), null);
  assert.equal(placeResultsOpen(1_000, 16_000), true);
  assert.equal(placeResultsOpen(1_000, 16_001), false);
});

test('place results are kept as a short list with a growing number, none lost', () => {
  let state = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'place.result',
    payload: { id: 'a', ok: true, message: 'Moved.' }
  });
  state = reduceControlsMessage(state, {
    type: 'place.result',
    payload: { id: 'b', ok: false, code: 'failed', message: 'x' }
  });
  assert.deepEqual(
    state.placeResults.map((entry) => [entry.seq, entry.info.id]),
    [
      [1, 'a'],
      [2, 'b']
    ]
  );
  for (let i = 0; i < 40; i += 1) {
    state = reduceControlsMessage(state, {
      type: 'place.result',
      payload: { id: `t${i}`, ok: true, message: 'Moved.' }
    });
  }
  assert.equal(state.placeResults.length, 24);
  assert.equal(state.placeResults[23].seq, 42);
  assert.equal(state.placeResults[0].seq, 19);
});
