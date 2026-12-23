"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const placements_1 = require("../src/services/placements");
const scenes_1 = require("../src/services/scenes");
const runningApps_1 = require("../src/services/runningApps");
const controlsState_1 = require("../src/services/controlsState");
const A = 'scr:0123456789abcdef';
const B = 'scr:fedcba9876543210';
const C = 'scr:aaaaaaaaaaaaaaaa';
const place = (screenId = A, extra = {}) => ({
    screenId,
    layout: 'left',
    number: 2,
    width: 1920,
    height: 1080,
    ...extra
});
const screen = (id, number, extra = {}) => ({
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
(0, node_test_1.default)('a scene without placements loads exactly as before, with no empty object added', () => {
    const scene = (0, scenes_1.validateScene)(base);
    strict_1.default.deepEqual(scene, base);
    strict_1.default.equal('placements' in scene, false);
    strict_1.default.deepEqual((0, scenes_1.validateScene)({ ...base, placements: {} }), base);
    strict_1.default.deepEqual((0, scenes_1.validateScene)({ ...base, placements: 'x' }), base);
    strict_1.default.equal((0, scenes_1.parseStoredScenes)(JSON.stringify([base]))[0].placements, undefined);
});
(0, node_test_1.default)('bad placements are dropped one by one and never make a scene invalid', () => {
    const placements = {
        pc1: {
            a: place(A),
            b: { ...place(B), layout: 'middle' },
            c: place(C)
        },
        pc2: { a: { ...place(A), number: 9 } },
        pc3: 'nope'
    };
    const scene = (0, scenes_1.validateScene)({ ...base, itemIds: ['a', 'b', 'c'], placements });
    strict_1.default.deepEqual(Object.keys(scene.placements ?? {}), ['pc1']);
    strict_1.default.deepEqual(Object.keys(scene.placements?.pc1 ?? {}).sort(), ['a', 'c']);
});
(0, node_test_1.default)('placement fields are checked strictly', () => {
    strict_1.default.ok((0, placements_1.parsePlacement)(place()));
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
        strict_1.default.equal((0, placements_1.parsePlacement)(bad), null, JSON.stringify(bad));
    }
    strict_1.default.deepEqual((0, placements_1.parsePlacement)({ ...place(), extra: 1 }), place());
});
(0, node_test_1.default)('keys are limited: ten PCs, 128 characters, and no prototype keys', () => {
    const many = {};
    for (let i = 0; i < 12; i += 1)
        many[`pc${i}`] = { a: place() };
    strict_1.default.equal(Object.keys((0, placements_1.parsePlacements)(many, ['a']) ?? {}).length, 10);
    strict_1.default.equal((0, placements_1.parsePlacements)({ ['p'.repeat(129)]: { a: place() } }, ['a']), undefined);
    const evil = JSON.parse('{"__proto__":{"a":{"screenId":"scr:0123456789abcdef","layout":"left","number":1,"width":1,"height":1}},"constructor":{"a":{}},"pc":{"__proto__":{},"prototype":{},"a":{"screenId":"scr:0123456789abcdef","layout":"left","number":1,"width":1,"height":1}}}');
    const parsed = (0, placements_1.parsePlacements)(evil, ['a', '__proto__', 'prototype']);
    strict_1.default.deepEqual(Object.keys(parsed ?? {}), ['pc']);
    strict_1.default.deepEqual(Object.keys(parsed?.pc ?? {}), ['a']);
    strict_1.default.equal({}.a, undefined);
});
(0, node_test_1.default)('a placement whose tile is gone is dropped, also when a tile is removed', () => {
    const scene = (0, scenes_1.validateScene)({
        ...base,
        placements: { pc1: { a: place(), b: place(B), gone: place(C) } }
    });
    strict_1.default.deepEqual(Object.keys(scene.placements?.pc1 ?? {}).sort(), ['a', 'b']);
    const after = (0, scenes_1.removeItemFromScenes)([scene], 'a');
    strict_1.default.deepEqual(Object.keys(after[0].placements?.pc1 ?? {}), ['b']);
    const last = (0, scenes_1.removeItemFromScenes)([{ ...scene, itemIds: ['a', 'b'] }], 'b');
    strict_1.default.equal(last[0].placements?.pc1.b, undefined);
    const noneLeft = (0, scenes_1.removeItemFromScenes)([{ ...base, itemIds: ['a', 'b'], placements: { pc1: { a: place() } } }], 'a');
    strict_1.default.equal('placements' in noneLeft[0], false);
    const untouched = (0, scenes_1.removeItemFromScenes)([scene], 'zzz');
    strict_1.default.equal(untouched[0], scene);
});
(0, node_test_1.default)('unpicking a tile in the editor draft drops its placement when the scene is saved', () => {
    const scene = (0, scenes_1.validateScene)({ ...base, placements: { pc1: { a: place(), b: place(B) } } });
    const result = (0, scenes_1.updateScene)([scene], 's', {
        name: 'Stream',
        itemIds: ['b'],
        delayMs: 0,
        placements: scene.placements
    });
    strict_1.default.ok(result.ok);
    if (result.ok)
        strict_1.default.deepEqual(Object.keys(result.scenes[0].placements?.pc1 ?? {}), ['b']);
});
(0, node_test_1.default)('two PCs keep separate choices', () => {
    let placements;
    placements = (0, placements_1.withPlacement)(placements, 'pc1', 'a', place(A));
    placements = (0, placements_1.withPlacement)(placements, 'pc2', 'a', place(B));
    strict_1.default.equal(placements?.pc1.a.screenId, A);
    strict_1.default.equal(placements?.pc2.a.screenId, B);
    placements = (0, placements_1.withPlacement)(placements, 'pc1', 'a', null);
    strict_1.default.deepEqual(Object.keys(placements ?? {}), ['pc2']);
    strict_1.default.equal((0, placements_1.withPlacement)(placements, 'pc2', 'a', null), undefined);
    strict_1.default.equal((0, placements_1.launchPlace)(placements, 'pc1', 'a', { move: true }), undefined, 'pc1 has no choice any more');
    strict_1.default.deepEqual((0, placements_1.launchPlace)(placements, 'pc2', 'a', { move: true }), {
        screenId: B,
        layout: 'left'
    });
});
(0, node_test_1.default)('place is sent only when the PC said move, true or false', () => {
    const placements = (0, placements_1.withPlacement)(undefined, 'pc', 'a', place(A));
    strict_1.default.equal((0, placements_1.canOfferPlacing)(null), false);
    strict_1.default.equal((0, placements_1.canOfferPlacing)({}), false);
    strict_1.default.equal((0, placements_1.canOfferPlacing)({ move: false }), true);
    strict_1.default.equal((0, placements_1.launchPlace)(placements, 'pc', 'a', null), undefined);
    strict_1.default.equal((0, placements_1.launchPlace)(placements, 'pc', 'a', {}), undefined);
    strict_1.default.ok((0, placements_1.launchPlace)(placements, 'pc', 'a', { move: false }));
    strict_1.default.equal((0, placements_1.launchPlace)(placements, null, 'a', { move: true }), undefined);
    strict_1.default.equal((0, placements_1.launchPlace)(placements, 'pc', 'b', { move: true }), undefined);
});
(0, node_test_1.default)('missing screens: remembered number, next free number on a clash, none without a list', () => {
    const scenes = [
        { placements: { pc: { a: place(C, { number: 3 }), b: place(B, { number: 2 }) } } }
    ];
    const connected = [screen(A, 1), screen(B, 2)];
    strict_1.default.deepEqual((0, placements_1.missingScreens)(scenes, 'pc', connected), [
        { id: C, number: 3, width: 1920, height: 1080 }
    ]);
    // A connected screen now has number 3: the missing one takes the next free number.
    const clash = [screen(A, 1), screen(B, 3)];
    strict_1.default.deepEqual((0, placements_1.missingScreens)([{ placements: { pc: { a: place(C, { number: 3 }) } } }], 'pc', clash).map((m) => m.number), [4]);
    strict_1.default.deepEqual((0, placements_1.missingScreens)(scenes, 'pc', null), []);
    strict_1.default.deepEqual((0, placements_1.missingScreens)(scenes, 'pc', []), []);
    strict_1.default.deepEqual((0, placements_1.missingScreens)(scenes, null, connected), []);
    strict_1.default.deepEqual((0, placements_1.missingScreens)(scenes, 'other', connected), []);
    strict_1.default.equal((0, placements_1.screenNumberOf)(C, connected, (0, placements_1.missingScreens)(scenes, 'pc', connected)), 3);
    strict_1.default.equal((0, placements_1.screenNumberOf)(B, connected, []), 2);
});
(0, node_test_1.default)('two missing screens with the same remembered number get different numbers', () => {
    const scenes = [
        { placements: { pc: { a: place(B, { number: 2 }), b: place(C, { number: 2 }) } } }
    ];
    const numbers = (0, placements_1.missingScreens)(scenes, 'pc', [screen(A, 1)]).map((m) => m.number);
    strict_1.default.deepEqual(numbers, [2, 3]);
});
(0, node_test_1.default)('refreshing numbers returns the same object when nothing changed', () => {
    const placements = { pc: { a: place(A, { number: 2 }) } };
    const same = (0, placements_1.refreshPlacements)(placements, 'pc', [screen(A, 2)]);
    strict_1.default.equal(same, placements);
    strict_1.default.equal((0, placements_1.refreshPlacements)(placements, 'pc', []), placements);
    strict_1.default.equal((0, placements_1.refreshPlacements)(placements, 'other', [screen(A, 1)]), placements);
    const changed = (0, placements_1.refreshPlacements)(placements, 'pc', [screen(A, 1, { width: 2560 })]);
    strict_1.default.notEqual(changed, placements);
    strict_1.default.equal(changed?.pc.a.number, 1);
    strict_1.default.equal(changed?.pc.a.width, 2560);
    strict_1.default.equal(placements.pc.a.number, 2);
});
(0, node_test_1.default)('place.result is parsed strictly and its message is cut', () => {
    strict_1.default.deepEqual((0, placements_1.parsePlaceResult)({ id: 'a', ok: true, message: 'Moved.' }), {
        id: 'a',
        ok: true,
        message: 'Moved.'
    });
    strict_1.default.equal((0, placements_1.parsePlaceResult)({ id: 'a', ok: false, code: 'weird', message: 'x' }), null);
    strict_1.default.equal((0, placements_1.parsePlaceResult)({ id: '', ok: true, message: 'x' }), null);
    strict_1.default.equal((0, placements_1.parsePlaceResult)({ id: 'a', ok: 'yes', message: 'x' }), null);
    strict_1.default.equal((0, placements_1.parsePlaceResult)({ id: 'a', ok: true }), null);
    strict_1.default.equal((0, placements_1.parsePlaceResult)(null), null);
    strict_1.default.equal((0, placements_1.parsePlaceResult)({ id: 'a', ok: true, message: 'm'.repeat(500) })?.message.length, 200);
});
(0, node_test_1.default)('manage keeps move and the controls state learns it and the place result', () => {
    strict_1.default.deepEqual((0, runningApps_1.parseManage)({ close: false, screens: true, move: false }), {
        close: false,
        screens: true,
        move: false
    });
    strict_1.default.deepEqual((0, runningApps_1.parseManage)({ close: true }), { close: true });
    const learned = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'running',
        payload: { ids: [], manage: { close: false, screens: true, move: true } }
    });
    strict_1.default.equal(learned.runningManage?.move, true);
    const listed = (0, controlsState_1.reduceControlsMessage)(learned, {
        type: 'running.apps',
        payload: { apps: [], close: false }
    });
    strict_1.default.equal(listed.runningManage?.move, true, 'a list without move keeps what was known');
    const off = (0, controlsState_1.reduceControlsMessage)(listed, {
        type: 'running.apps',
        payload: { apps: [], close: false, move: false }
    });
    strict_1.default.equal(off.runningManage?.move, false);
    const result = (0, controlsState_1.reduceControlsMessage)(off, {
        type: 'place.result',
        payload: { id: 'a', ok: false, code: 'failed', message: 'x' }
    });
    strict_1.default.equal(result.placeResults[0].info.id, 'a');
    strict_1.default.equal((0, controlsState_1.reduceControlsMessage)(off, { type: 'place.result', payload: { id: 'a' } }).placeResults
        .length, 0);
});
const entry = (name, missingNumber = null) => ({ name, missingNumber });
const run = (...names) => (0, placements_1.startPlaceRun)(new Map(names.map(([id, name, n]) => [id, entry(name, n)])));
const give = (r, id, code, ok = false) => {
    const next = (0, placements_1.acceptPlaceResult)(r, {
        id,
        ok,
        ...(code ? { code: code } : {}),
        message: 'm'
    });
    strict_1.default.ok(next);
    return next;
};
(0, node_test_1.default)('notice texts: missing screen, one app and several', () => {
    let r = run(['o', 'OBS Studio', 3], ['d', 'Discord', 3]);
    r = give(r, 'o', 'screen_missing', true);
    strict_1.default.equal((0, placements_1.placeNotice)('Launched 4 of 4', r, 1), "Launched 4 of 4. Screen 3 isn't connected, OBS Studio opened on Screen 1");
    r = give(r, 'd', 'screen_missing', true);
    strict_1.default.equal((0, placements_1.placeNotice)('Launched 4 of 4', r, 1), "Launched 4 of 4. Screen 3 isn't connected, OBS Studio and 1 more opened on Screen 1");
    const two = give(give(run(['o', 'OBS', 3], ['d', 'Discord', 4]), 'o', 'screen_missing', true), 'd', 'screen_missing', true);
    strict_1.default.match((0, placements_1.placeNotice)('x', two, 1), /^x\. Screens 3 and 4 aren't connected, OBS and 1 more opened on Screen 1$/);
});
(0, node_test_1.default)('notice texts: moving off once, full screen, could not move, and their order', () => {
    let r = run(['a', 'A', null], ['b', 'B', null], ['c', 'C', null], ['d', 'D', null], ['e', 'E', null]);
    r = give(r, 'a', 'failed');
    r = give(r, 'b', 'moving_off');
    r = give(r, 'c', 'fullscreen');
    r = give(r, 'd', 'moving_off');
    r = give(r, 'e', 'screen_missing', true);
    strict_1.default.equal((0, placements_1.placeNotice)('Launched 5 of 5', r, 2), "Launched 5 of 5. E opened on Screen 2. Moving windows is off on your PC. C is full screen and was left where it is. Couldn't move A");
    const failures = give(give(run(['a', 'Discord', null], ['b', 'Spotify', null]), 'a', 'no_window'), 'b', 'blocked');
    strict_1.default.equal((0, placements_1.placeNotice)('L', failures, 1), "L. Couldn't move Discord and 1 more");
    const full = give(give(run(['a', 'A', null], ['b', 'B', null]), 'a', 'fullscreen'), 'b', 'fullscreen');
    strict_1.default.equal((0, placements_1.placeNotice)('L', full, 1), 'L. A and 1 more are full screen and were left where they are');
    const fine = give(run(['a', 'A', null]), 'a', undefined, true);
    strict_1.default.equal((0, placements_1.placeNotice)('Launched 1 of 1', fine, 1), 'Launched 1 of 1');
});
(0, node_test_1.default)('late, foreign and repeated results are ignored', () => {
    const r = run(['a', 'A', null]);
    strict_1.default.equal((0, placements_1.acceptPlaceResult)(r, { id: 'zzz', ok: false, code: 'failed', message: 'x' }), null);
    const done = give(r, 'a', 'failed');
    strict_1.default.equal((0, placements_1.acceptPlaceResult)(done, { id: 'a', ok: false, code: 'failed', message: 'x' }), null);
    strict_1.default.equal((0, placements_1.placeResultsOpen)(1_000, 16_000), true);
    strict_1.default.equal((0, placements_1.placeResultsOpen)(1_000, 16_001), false);
});
(0, node_test_1.default)('place results are kept as a short list with a growing number, none lost', () => {
    let state = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'place.result',
        payload: { id: 'a', ok: true, message: 'Moved.' }
    });
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'place.result',
        payload: { id: 'b', ok: false, code: 'failed', message: 'x' }
    });
    strict_1.default.deepEqual(state.placeResults.map((entry) => [entry.seq, entry.info.id]), [
        [1, 'a'],
        [2, 'b']
    ]);
    for (let i = 0; i < 40; i += 1) {
        state = (0, controlsState_1.reduceControlsMessage)(state, {
            type: 'place.result',
            payload: { id: `t${i}`, ok: true, message: 'Moved.' }
        });
    }
    strict_1.default.equal(state.placeResults.length, 24);
    strict_1.default.equal(state.placeResults[23].seq, 42);
    strict_1.default.equal(state.placeResults[0].seq, 19);
});
