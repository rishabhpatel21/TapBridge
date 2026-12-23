"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const screens_1 = require("../src/services/screens");
const runningApps_1 = require("../src/services/runningApps");
const controlsState_1 = require("../src/services/controlsState");
const screen = (id, extra = {}) => ({
    id,
    number: 1,
    main: true,
    x: 0,
    y: 0,
    width: 1920,
    height: 1080,
    ...extra
});
const TWO = [
    screen('a'),
    screen('b', { number: 2, main: false, x: 1920, width: 2560, height: 1440 })
];
const app = (id, extra = {}) => ({
    id,
    name: id,
    state: 'open',
    windows: 1,
    ...extra
});
// ------------------------------------------------------------------------------- parsing
(0, node_test_1.default)('parseScreens keeps good screens by number and drops bad rows', () => {
    const parsed = (0, screens_1.parseScreens)([
        TWO[1],
        TWO[0],
        null,
        'x',
        { ...TWO[0], id: '' },
        { ...TWO[0], id: 'c', number: 0 },
        { ...TWO[0], id: 'd', number: 9 },
        { ...TWO[0], id: 'e', width: 0 },
        { ...TWO[0], id: 'f', x: 1.5 },
        { ...TWO[0], id: 'g', main: 'yes' },
        { ...TWO[0], id: 'a', number: 5 },
        { ...TWO[0], id: 'h', number: 1 }
    ]);
    strict_1.default.deepEqual(parsed.map((s) => [s.id, s.number]), [
        ['a', 1],
        ['b', 2]
    ]);
    strict_1.default.deepEqual((0, screens_1.parseScreens)('x'), []);
    strict_1.default.deepEqual((0, screens_1.parseScreens)(undefined), []);
});
(0, node_test_1.default)('parseScreens keeps at most 8 screens, negative positions and one main screen', () => {
    const many = Array.from({ length: 12 }, (_, i) => screen(`s${i}`, { number: (i % 8) + 1, x: -i * 10, y: -5, main: true }));
    const parsed = (0, screens_1.parseScreens)(many);
    strict_1.default.ok(parsed.length <= screens_1.MAX_SCREENS);
    strict_1.default.equal(parsed.filter((s) => s.main).length, 1);
    strict_1.default.ok(parsed.some((s) => s.x < 0));
});
(0, node_test_1.default)('screen ids of an app are kept, without repeats', () => {
    strict_1.default.deepEqual((0, screens_1.parseScreenIds)(['a', 'b', 'a', 5, '']), ['a', 'b']);
    strict_1.default.equal((0, screens_1.parseScreenIds)([]), null);
    strict_1.default.equal((0, screens_1.parseScreenIds)('a'), null);
    const apps = (0, runningApps_1.parseRunningApps)([
        { id: 'x', name: 'X', state: 'open', windows: 1, screenIds: ['a', 'b'] },
        { id: 'y', name: 'Y', state: 'open', windows: 1 }
    ]);
    strict_1.default.deepEqual(apps[0].screenIds, ['a', 'b']);
    strict_1.default.equal(apps[1].screenIds, undefined);
});
(0, node_test_1.default)('screensInOrder is left to right, then top to bottom', () => {
    const ordered = (0, screens_1.screensInOrder)([
        screen('r', { number: 3, x: 1920, y: 500, main: false }),
        screen('l', { number: 2, x: -1920, main: false }),
        screen('m'),
        screen('t', { number: 4, x: 1920, y: 0, main: false })
    ]);
    strict_1.default.deepEqual(ordered.map((s) => s.id), ['l', 'm', 't', 'r']);
});
(0, node_test_1.default)('sizeText uses the multiplication sign', () => {
    strict_1.default.equal((0, screens_1.sizeText)({ width: 1920, height: 1080 }), '1920 \u00d7 1080');
});
// --------------------------------------------------------------------------------- the map
const inside = (rects, w, h) => rects.every((r) => r.left >= -1e-9 &&
    r.top >= -1e-9 &&
    r.left + r.width <= w + 1e-9 &&
    r.top + r.height <= h + 1e-9);
const overlaps = (a, b) => a.left < b.left + b.width - 1e-9 &&
    b.left < a.left + a.width - 1e-9 &&
    a.top < b.top + b.height - 1e-9 &&
    b.top < a.top + a.height - 1e-9;
const noOverlap = (rects) => rects.every((a, i) => rects.every((b, j) => i === j || !overlaps(a, b)));
(0, node_test_1.default)('one screen fills the box as far as its proportions allow, centred', () => {
    const [rect] = (0, screens_1.fitScreens)([screen('a')], 300, 200);
    strict_1.default.ok(Math.abs(rect.width / rect.height - 1920 / 1080) < 1e-9);
    strict_1.default.ok(Math.abs(rect.left + rect.width / 2 - 150) < 1e-9);
    strict_1.default.ok(Math.abs(rect.top + rect.height / 2 - 100) < 1e-9);
    strict_1.default.ok(Math.abs(rect.width - 300 * screens_1.SCREEN_DRAW_FACTOR) < 1e-9);
});
(0, node_test_1.default)('two screens side by side keep their arrangement, proportions and a visible gap', () => {
    const rects = (0, screens_1.fitScreens)(TWO, 320, 180);
    strict_1.default.ok(inside(rects, 320, 180));
    strict_1.default.ok(noOverlap(rects));
    strict_1.default.ok(rects[0].left < rects[1].left);
    for (const [i, s] of TWO.entries()) {
        strict_1.default.ok(Math.abs(rects[i].width / rects[i].height - s.width / s.height) < 1e-9);
    }
    // Heights keep their true ratio: 1440 against 1080.
    strict_1.default.ok(Math.abs(rects[1].height / rects[0].height - 1440 / 1080) < 1e-9);
    strict_1.default.ok(rects[1].left - (rects[0].left + rects[0].width) > 1);
});
(0, node_test_1.default)('three screens, one stacked above, stay inside and apart', () => {
    const three = [
        screen('main'),
        screen('right', { number: 2, main: false, x: 1920, y: 0 }),
        screen('top', { number: 3, main: false, x: 0, y: -1080 })
    ];
    const rects = (0, screens_1.fitScreens)(three, 300, 212);
    strict_1.default.ok(inside(rects, 300, 212));
    strict_1.default.ok(noOverlap(rects));
    strict_1.default.ok(rects[2].top + rects[2].height < rects[0].top);
    strict_1.default.ok(Math.abs(rects[1].top - rects[0].top) < 1e-9);
});
(0, node_test_1.default)('very different sizes keep their relative size', () => {
    const mixed = [
        screen('big', { width: 3840, height: 2160 }),
        screen('small', { number: 2, main: false, x: 3840, y: 400, width: 1280, height: 720 }),
        screen('tall', { number: 3, main: false, x: -1080, y: -200, width: 1080, height: 1920 })
    ];
    const rects = (0, screens_1.fitScreens)(mixed, 280, 140);
    strict_1.default.ok(inside(rects, 280, 140));
    strict_1.default.ok(noOverlap(rects));
    strict_1.default.ok(Math.abs(rects[0].width / rects[1].width - 3) < 1e-9);
    strict_1.default.ok(Math.abs(rects[2].height / rects[2].width - 1920 / 1080) < 1e-9);
});
(0, node_test_1.default)('eight screens in a row all fit', () => {
    const row = Array.from({ length: 8 }, (_, i) => screen(`s${i}`, { number: i + 1, main: i === 0, x: i * 1920 }));
    const rects = (0, screens_1.fitScreens)(row, 300, 100);
    strict_1.default.equal(rects.length, 8);
    strict_1.default.ok(inside(rects, 300, 100));
    strict_1.default.ok(noOverlap(rects));
});
(0, node_test_1.default)('an empty list or an empty box gives nothing', () => {
    strict_1.default.deepEqual((0, screens_1.fitScreens)([], 300, 100), []);
    strict_1.default.deepEqual((0, screens_1.fitScreens)(TWO, 0, 100), []);
    strict_1.default.deepEqual((0, screens_1.fitScreens)(TWO, 100, -1), []);
    strict_1.default.deepEqual((0, screens_1.fitScreens)(TWO, Number.NaN, 100), []);
});
(0, node_test_1.default)('withAlpha turns hex and rgb colours into rgba and leaves others alone', () => {
    strict_1.default.equal((0, screens_1.withAlpha)('#9b9a95', 0.4), 'rgba(155, 154, 149, 0.4)');
    strict_1.default.equal((0, screens_1.withAlpha)('rgba(1, 2, 3, 0.9)', 0.4), 'rgba(1, 2, 3, 0.4)');
    strict_1.default.equal((0, screens_1.withAlpha)('red', 0.4), 'red');
});
// ---------------------------------------------------------------------------------- texts
(0, node_test_1.default)('appsOnScreen finds the apps with a window there, and appsText names at most two', () => {
    const apps = [
        app('Chrome', { screenIds: ['a', 'b'] }),
        app('VS Code', { screenIds: ['a'] }),
        app('Slack', { screenIds: ['a'] }),
        app('Spotify', { screenIds: ['b'] }),
        app('Mystery')
    ];
    strict_1.default.deepEqual((0, screens_1.appsOnScreen)(apps, 'a').map((a) => a.id), ['Chrome', 'VS Code', 'Slack']);
    strict_1.default.deepEqual((0, screens_1.appsOnScreen)(null, 'a'), []);
    strict_1.default.equal((0, screens_1.appsText)((0, screens_1.appsOnScreen)(apps, 'a')), 'Chrome, VS Code +1');
    strict_1.default.equal((0, screens_1.appsText)((0, screens_1.appsOnScreen)(apps, 'b')), 'Chrome, Spotify');
    strict_1.default.equal((0, screens_1.appsText)([app('Solo')]), 'Solo');
    strict_1.default.equal((0, screens_1.appsText)([]), '');
});
(0, node_test_1.default)('titles, details and rows read like the design', () => {
    strict_1.default.equal((0, screens_1.screenTitle)(TWO[0]), 'Screen 1 \u00b7 Main');
    strict_1.default.equal((0, screens_1.screenTitle)(TWO[1]), 'Screen 2');
    const apps = [app('Chrome', { screenIds: ['b'] }), app('VS Code', { screenIds: ['b'] })];
    strict_1.default.equal((0, screens_1.screenDetail)(TWO[0], apps), '1920 \u00d7 1080');
    strict_1.default.equal((0, screens_1.screenDetail)(TWO[1], apps), '2560 \u00d7 1440 \u00b7 Chrome, VS Code');
    const rows = (0, screens_1.buildScreenRows)([TWO[1], TWO[0]], apps);
    strict_1.default.deepEqual(rows.map((r) => r.title), ['Screen 1 \u00b7 Main', 'Screen 2']);
    strict_1.default.equal(rows[1].label, 'Screen 2, 2560 \u00d7 1440 \u00b7 Chrome, VS Code');
    strict_1.default.equal((0, screens_1.screensSubtitle)(3, 'Desk PC'), '3 screens on Desk PC');
    strict_1.default.equal((0, screens_1.screensSubtitle)(1, 'Desk PC'), '1 screen on Desk PC');
});
(0, node_test_1.default)('row text names the screen only when the PC has two or more', () => {
    const on = (state, windows, id = 'a') => app('X', { state, windows, screenIds: [id] });
    const three = [...TWO, screen('c', { number: 3, main: false, x: 4480 })];
    strict_1.default.equal((0, runningApps_1.rowStateText)(on('front', 1), false, TWO), 'On top \u00b7 Screen 1');
    strict_1.default.equal((0, runningApps_1.rowStateText)(on('open', 1, 'b'), false, TWO), 'Open \u00b7 Screen 2');
    strict_1.default.equal((0, runningApps_1.rowStateText)(on('open', 2, 'c'), false, three), 'Open \u00b7 2 windows \u00b7 Screen 3');
    strict_1.default.equal((0, runningApps_1.rowStateText)(on('minimised', 1), false, TWO), 'Minimised \u00b7 Screen 1');
    strict_1.default.equal((0, runningApps_1.rowStateText)(on('open', 1), true, TWO), 'Still open. Check your PC.');
    // One screen, no screens, an old PC, or an unknown screen id: unchanged.
    strict_1.default.equal((0, runningApps_1.rowStateText)(on('front', 1), false, [TWO[0]]), 'On top');
    strict_1.default.equal((0, runningApps_1.rowStateText)(on('open', 2), false), 'Open \u00b7 2 windows');
    strict_1.default.equal((0, runningApps_1.rowStateText)(app('X'), false, TWO), 'Open');
    strict_1.default.equal((0, runningApps_1.rowStateText)(on('open', 1, 'zzz'), false, TWO), 'Open');
    strict_1.default.equal((0, screens_1.screenSuffix)(on('open', 1, 'b'), TWO), ' \u00b7 Screen 2');
});
(0, node_test_1.default)('the app on two screens names the screen of its topmost window', () => {
    const both = app('X', { screenIds: ['b', 'a'] });
    strict_1.default.equal((0, runningApps_1.rowStateText)(both, false, TWO), 'Open \u00b7 Screen 2');
    const rows = (0, runningApps_1.buildRunningRows)([both], { close: true, screens: true }, [], TWO);
    strict_1.default.equal(rows[0].stateText, 'Open \u00b7 Screen 2');
    strict_1.default.equal(rows[0].label, 'X, Open \u00b7 Screen 2');
});
// ------------------------------------------------------------------------------ identify
(0, node_test_1.default)('Identify is sent only to a PC that said it can list screens', () => {
    strict_1.default.deepEqual((0, screens_1.screensIdentifyMessage)({ close: false, screens: true }), {
        type: 'screens.identify'
    });
    strict_1.default.equal((0, screens_1.screensIdentifyMessage)({ close: true }), null);
    strict_1.default.equal((0, screens_1.screensIdentifyMessage)(null), null);
});
(0, node_test_1.default)('the screens button shows only with the PC saying so and two or more screens', () => {
    const manage = { close: false, screens: true };
    strict_1.default.equal((0, screens_1.showScreensButton)(manage, TWO), true);
    strict_1.default.equal((0, screens_1.showScreensButton)(manage, [TWO[0]]), false);
    strict_1.default.equal((0, screens_1.showScreensButton)(manage, []), false);
    strict_1.default.equal((0, screens_1.showScreensButton)({ close: false }, TWO), false);
    strict_1.default.equal((0, screens_1.showScreensButton)(null, TWO), false);
});
(0, node_test_1.default)('identify answers are parsed and only a failure is shown', () => {
    strict_1.default.deepEqual((0, screens_1.parseIdentifyResult)({ ok: false, message: 'Wait' }), {
        ok: false,
        message: 'Wait'
    });
    strict_1.default.equal((0, screens_1.parseIdentifyResult)({ ok: 'no', message: 'x' }), null);
    strict_1.default.equal((0, screens_1.parseIdentifyResult)(null), null);
    strict_1.default.equal((0, screens_1.identifyNotice)({ ok: false, message: 'Please wait.' }), 'Please wait.');
    strict_1.default.equal((0, screens_1.identifyNotice)({ ok: true, message: 'Look at your screens.' }), null);
    strict_1.default.equal((0, screens_1.identifyNotice)(null), null);
});
// ----------------------------------------------------------------- controls state traps
(0, node_test_1.default)('manage keeps the screens flag and an old PC never gets one', () => {
    strict_1.default.deepEqual((0, runningApps_1.parseManage)({ close: true, screens: true }), { close: true, screens: true });
    strict_1.default.deepEqual((0, runningApps_1.parseManage)({ close: true, screens: 'yes' }), { close: true });
    strict_1.default.deepEqual((0, runningApps_1.parseManage)({ close: true }), { close: true });
    strict_1.default.equal((0, runningApps_1.runningListMessage)({ close: true }) !== null, true);
    strict_1.default.equal((0, screens_1.screensIdentifyMessage)((0, runningApps_1.parseManage)({ close: true })), null);
});
(0, node_test_1.default)('running.apps keeps the screens flag the running message gave, and stores the screens', () => {
    let state = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'running',
        payload: { ids: [], manage: { close: false, screens: true } }
    });
    strict_1.default.deepEqual(state.runningManage, { close: false, screens: true });
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'running.apps',
        payload: { apps: [], close: true, screens: TWO }
    });
    strict_1.default.deepEqual(state.runningManage, { close: true, screens: true });
    strict_1.default.equal(state.runningScreens?.length, 2);
    // An answer without screens keeps the last ones and the flag.
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'running.apps',
        payload: { apps: [], close: true }
    });
    strict_1.default.deepEqual(state.runningManage, { close: true, screens: true });
    strict_1.default.equal(state.runningScreens?.length, 2);
});
(0, node_test_1.default)('an old PC app never gets a screens flag or screens', () => {
    let state = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'running',
        payload: { ids: [], manage: { close: true } }
    });
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'running.apps',
        payload: { apps: [], close: true }
    });
    strict_1.default.deepEqual(state.runningManage, { close: true });
    strict_1.default.equal(state.runningScreens, null);
});
(0, node_test_1.default)('the running comparison also looks at screens', () => {
    const first = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'running',
        payload: { ids: [], manage: { close: true } }
    });
    const same = (0, controlsState_1.reduceControlsMessage)(first, {
        type: 'running',
        payload: { ids: [], manage: { close: true } }
    });
    strict_1.default.equal(same, first);
    const upgraded = (0, controlsState_1.reduceControlsMessage)(first, {
        type: 'running',
        payload: { ids: [], manage: { close: true, screens: true } }
    });
    strict_1.default.notEqual(upgraded, first);
    strict_1.default.deepEqual(upgraded.runningManage, { close: true, screens: true });
});
(0, node_test_1.default)('screens that arrive without a manage flag still count as a PC that knows screens', () => {
    const state = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'running.apps',
        payload: { apps: [], close: false, screens: TWO }
    });
    strict_1.default.deepEqual(state.runningManage, { close: false, screens: true });
});
(0, node_test_1.default)('the identify answer is stored as a new object each time', () => {
    const first = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'screens.identify.result',
        payload: { ok: false, message: 'Wait' }
    });
    const second = (0, controlsState_1.reduceControlsMessage)(first, {
        type: 'screens.identify.result',
        payload: { ok: false, message: 'Wait' }
    });
    strict_1.default.deepEqual(first.screensIdentifyResult, { ok: false, message: 'Wait' });
    strict_1.default.notEqual(second.screensIdentifyResult, first.screensIdentifyResult);
    const junk = (0, controlsState_1.reduceControlsMessage)(first, {
        type: 'screens.identify.result',
        payload: { ok: 'x' }
    });
    strict_1.default.equal(junk, first);
});
(0, node_test_1.default)('disconnecting clears the screens and the identify answer like the running apps', () => {
    let state = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'running.apps',
        payload: { apps: [], close: true, screens: TWO }
    });
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'screens.identify.result',
        payload: { ok: true, message: 'Look at your screens.' }
    });
    const dropped = (0, controlsState_1.dropRunningState)(state);
    strict_1.default.equal(dropped.runningScreens, null);
    strict_1.default.equal(dropped.screensIdentifyResult, null);
    strict_1.default.equal(dropped.runningManage, null);
    strict_1.default.equal((0, controlsState_1.dropRunningState)(dropped), dropped);
});
(0, node_test_1.default)('a good identify answer keeps the button off for 3 seconds, a failed one does not', () => {
    strict_1.default.equal(screens_1.IDENTIFY_COOLDOWN_MS, 3_000);
    strict_1.default.ok(screens_1.IDENTIFY_COOLDOWN_MS < screens_1.IDENTIFY_WAIT_MS);
    strict_1.default.equal((0, screens_1.identifyCooldown)({ ok: true, message: 'Look at your screens.' }), true);
    strict_1.default.equal((0, screens_1.identifyCooldown)({ ok: false, message: 'Please wait.' }), false);
    strict_1.default.equal((0, screens_1.identifyCooldown)(null), false);
});
(0, node_test_1.default)('a tall screen gets a neck between the screen and its stand', () => {
    const minimum = screens_1.MAP_NECK_MIN_BOX_HEIGHT + screens_1.MAP_NECK_HEIGHT + screens_1.MAP_STAND_HEIGHT;
    const tall = (0, screens_1.screenDrawing)(minimum);
    strict_1.default.equal(tall.neck, true);
    strict_1.default.equal(tall.boxHeight, screens_1.MAP_NECK_MIN_BOX_HEIGHT);
    strict_1.default.equal(screens_1.MAP_NECK_WIDTH, 8);
    strict_1.default.equal(screens_1.MAP_NECK_HEIGHT, 4);
    strict_1.default.equal((0, screens_1.screenDrawing)(minimum - 1).neck, false);
});
(0, node_test_1.default)('the whole drawing stays inside the rectangle of the screen', () => {
    for (let height = 1; height <= 200; height += 1) {
        const d = (0, screens_1.screenDrawing)(height);
        const used = d.boxHeight +
            (d.neck ? screens_1.MAP_NECK_HEIGHT : 0) +
            (d.stand ? screens_1.MAP_STAND_HEIGHT + (d.neck ? 0 : screens_1.MAP_STAND_GAP) : 0);
        strict_1.default.ok(used <= height, `height ${height} uses ${used}`);
        strict_1.default.ok(d.boxHeight >= 1);
    }
});
