"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const runningApps_1 = require("../src/services/runningApps");
const controlsState_1 = require("../src/services/controlsState");
const app = (id, over = {}) => ({
    id,
    name: id.toUpperCase(),
    state: 'open',
    windows: 1,
    ...over
});
(0, node_test_1.default)('row text says On top, Open, how many windows, Minimised, or that it is still open', () => {
    strict_1.default.equal((0, runningApps_1.rowStateText)(app('a', { state: 'front' }), false), 'On top');
    strict_1.default.equal((0, runningApps_1.rowStateText)(app('a', { state: 'front', windows: 3 }), false), 'On top');
    strict_1.default.equal((0, runningApps_1.rowStateText)(app('a'), false), 'Open');
    strict_1.default.equal((0, runningApps_1.rowStateText)(app('a', { windows: 2 }), false), 'Open · 2 windows');
    strict_1.default.equal((0, runningApps_1.rowStateText)(app('a', { state: 'minimised' }), false), 'Minimised');
    strict_1.default.equal((0, runningApps_1.rowStateText)(app('a', { state: 'front' }), true), 'Still open. Check your PC.');
});
(0, node_test_1.default)('the app in front is first and the rest keep their earlier order', () => {
    const first = (0, runningApps_1.orderRunningApps)([app('a'), app('b'), app('c')], []);
    strict_1.default.deepEqual(first.apps.map((a) => a.id), ['a', 'b', 'c']);
    // c comes to the front; a and b keep their places.
    const second = (0, runningApps_1.orderRunningApps)([app('c', { state: 'front' }), app('a'), app('b')], first.order);
    strict_1.default.deepEqual(second.apps.map((a) => a.id), ['c', 'a', 'b']);
    // b comes to the front next; the rest stay in the order they had.
    const third = (0, runningApps_1.orderRunningApps)([app('b', { state: 'front' }), app('c'), app('a')], second.order);
    strict_1.default.deepEqual(third.apps.map((a) => a.id), ['b', 'a', 'c']);
});
(0, node_test_1.default)('a new app is added at the end and a closed app drops out of the order', () => {
    const first = (0, runningApps_1.orderRunningApps)([app('a'), app('b')], []);
    const next = (0, runningApps_1.orderRunningApps)([app('z'), app('a')], first.order);
    strict_1.default.deepEqual(next.apps.map((a) => a.id), ['a', 'z']);
    strict_1.default.deepEqual(next.order, ['a', 'z']);
});
(0, node_test_1.default)('still open marks are set by a still_open answer and clear when the app leaves the list', () => {
    let marks = [];
    marks = (0, runningApps_1.markStillOpen)(marks, 'a');
    marks = (0, runningApps_1.markStillOpen)(marks, 'a');
    marks = (0, runningApps_1.markStillOpen)(marks, 'b');
    strict_1.default.deepEqual(marks, ['a', 'b']);
    strict_1.default.deepEqual((0, runningApps_1.pruneStillOpen)(marks, [app('a')]), ['a']);
    strict_1.default.deepEqual((0, runningApps_1.pruneStillOpen)(marks, []), []);
    const kept = ['a'];
    strict_1.default.equal((0, runningApps_1.pruneStillOpen)(kept, [app('a')]), kept);
});
(0, node_test_1.default)('the card summary names two apps, counts the rest, and invites a look when none are known', () => {
    strict_1.default.equal((0, runningApps_1.cardSummary)([], false), null);
    strict_1.default.equal((0, runningApps_1.cardSummary)([], true), "See what's open");
    strict_1.default.equal((0, runningApps_1.cardSummary)(['Word'], true), 'Word');
    strict_1.default.equal((0, runningApps_1.cardSummary)(['Word', 'Chrome'], false), 'Word · Chrome');
    strict_1.default.equal((0, runningApps_1.cardSummary)(['Word', 'Chrome', 'Spotify', 'Steam'], false), 'Word · Chrome +2');
});
(0, node_test_1.default)('the close sheet explains close and force close, and counts windows when there are several', () => {
    const one = (0, runningApps_1.closeSheetCopy)(app('w', { name: 'Word' }));
    strict_1.default.equal(one.title, 'Close Word?');
    strict_1.default.equal(one.body, 'Close lets Word ask you to save first. Force close ends it right away, and unsaved work is lost.');
    const many = (0, runningApps_1.closeSheetCopy)(app('w', { name: 'Word', windows: 2 }));
    strict_1.default.equal(many.body, `${one.body} This closes all 2 windows.`);
});
(0, node_test_1.default)('no manage means no new messages are built', () => {
    strict_1.default.equal((0, runningApps_1.runningListMessage)(null), null);
    strict_1.default.equal((0, runningApps_1.runningActionMessage)(null, 'focus', 'a'), null);
    strict_1.default.equal((0, runningApps_1.runningActionMessage)(null, 'close', 'a'), null);
    strict_1.default.deepEqual((0, runningApps_1.runningListMessage)({ close: false }), { type: 'running.list' });
    strict_1.default.deepEqual((0, runningApps_1.runningActionMessage)({ close: false }, 'focus', 'a'), {
        type: 'running.action',
        payload: { action: 'focus', id: 'a' }
    });
});
(0, node_test_1.default)('close and force close are never built while closing is off', () => {
    strict_1.default.equal((0, runningApps_1.runningActionMessage)({ close: false }, 'close', 'a'), null);
    strict_1.default.equal((0, runningApps_1.runningActionMessage)({ close: false }, 'force_close', 'a'), null);
    strict_1.default.deepEqual((0, runningApps_1.runningActionMessage)({ close: true }, 'force_close', 'a'), {
        type: 'running.action',
        payload: { action: 'force_close', id: 'a' }
    });
});
(0, node_test_1.default)('polling runs only while the pop-up is open, connected, in the foreground and managed', () => {
    const on = { open: true, connected: true, appActive: true, manage: { close: false } };
    strict_1.default.equal((0, runningApps_1.shouldPollRunning)(on), true);
    strict_1.default.equal((0, runningApps_1.shouldPollRunning)({ ...on, open: false }), false);
    strict_1.default.equal((0, runningApps_1.shouldPollRunning)({ ...on, connected: false }), false);
    strict_1.default.equal((0, runningApps_1.shouldPollRunning)({ ...on, appActive: false }), false);
    strict_1.default.equal((0, runningApps_1.shouldPollRunning)({ ...on, manage: null }), false);
    strict_1.default.equal(runningApps_1.RUNNING_POLL_MS, 4000);
});
(0, node_test_1.default)('the notice depends on what the PC can do', () => {
    strict_1.default.equal((0, runningApps_1.modalNotice)(null), runningApps_1.UPDATE_PC_NOTICE);
    strict_1.default.equal(runningApps_1.UPDATE_PC_NOTICE, 'Switching and closing apps needs the latest TapBridge on a Windows PC.');
    strict_1.default.equal((0, runningApps_1.modalNotice)({ close: false }), runningApps_1.CLOSING_OFF_NOTICE);
    strict_1.default.equal(runningApps_1.CLOSING_OFF_NOTICE, 'Closing apps is off. To use it, turn on "Close apps" in TapBridge Settings on your PC.');
    strict_1.default.equal((0, runningApps_1.modalNotice)({ close: true }), null);
});
(0, node_test_1.default)('rows: X only when closing is on, a Force close pill after still open, and one app on top', () => {
    const apps = [app('a', { state: 'front' }), app('b'), app('c', { windows: 2 })];
    const on = (0, runningApps_1.buildRunningRows)(apps, { close: true }, ['c']);
    strict_1.default.deepEqual(on.map((r) => [r.id, r.onTop, r.showClose, r.showForceClose, r.tone]), [
        ['a', true, true, false, 'front'],
        ['b', false, true, false, 'normal'],
        ['c', false, false, true, 'danger']
    ]);
    strict_1.default.equal(on[2].stateText, 'Still open. Check your PC.');
    const off = (0, runningApps_1.buildRunningRows)(apps, { close: false }, []);
    strict_1.default.ok(off.every((r) => !r.showClose && !r.showForceClose));
    strict_1.default.match(on[0].label, /A, On top/);
});
(0, node_test_1.default)('without manage the launcher apps known to be running are shown without buttons', () => {
    const rows = (0, runningApps_1.fallbackApps)([
        { id: 'x', name: 'Spotify' },
        { id: 'y', name: 'Chrome' }
    ]);
    strict_1.default.deepEqual(rows, [
        { id: 'x', appId: 'x', name: 'Spotify', state: 'open', windows: 1 },
        { id: 'y', appId: 'y', name: 'Chrome', state: 'open', windows: 1 }
    ]);
    const view = (0, runningApps_1.buildRunningRows)(rows, null, []);
    strict_1.default.ok(view.every((r) => !r.showClose && !r.showForceClose && !r.canFocus));
});
(0, node_test_1.default)('a failed result shows its message in the pop-up, but still open is shown on the row', () => {
    strict_1.default.equal((0, runningApps_1.resultNotice)({ action: 'focus', id: 'a', ok: false, code: 'blocked', message: 'Kept back' }), 'Kept back');
    strict_1.default.equal((0, runningApps_1.resultNotice)({ action: 'focus', id: 'a', ok: true, message: 'Done' }), null);
    strict_1.default.equal((0, runningApps_1.resultNotice)({ action: 'close', id: 'a', ok: false, code: 'still_open', message: 'x' }), null);
    strict_1.default.equal((0, runningApps_1.resultNotice)(null), null);
});
(0, node_test_1.default)('apps from the PC are cleaned, capped and de-duplicated', () => {
    strict_1.default.deepEqual((0, runningApps_1.parseRunningApps)('nope'), []);
    const raw = [
        { id: 'a', name: 'A', state: 'front', windows: 2 },
        { id: 'a', name: 'dup', state: 'open', windows: 1 },
        { id: '', name: 'no id', state: 'open', windows: 1 },
        { id: 'b', name: 'B', state: 'weird', windows: 1 },
        { id: 'c', name: 'C', state: 'open', windows: -3 },
        null,
        5
    ];
    strict_1.default.deepEqual((0, runningApps_1.parseRunningApps)(raw), [
        { id: 'a', name: 'A', state: 'front', windows: 2 },
        { id: 'c', name: 'C', state: 'open', windows: 1 }
    ]);
    const many = Array.from({ length: 80 }, (_, i) => ({
        id: `i${i}`,
        name: `n${i}`,
        state: 'open',
        windows: 1
    }));
    strict_1.default.equal((0, runningApps_1.parseRunningApps)(many).length, runningApps_1.MAX_RUNNING_APPS);
    strict_1.default.deepEqual((0, runningApps_1.parseRunningApps)([
        { id: 'a', name: 'A', state: 'front', windows: 1 },
        { id: 'b', name: 'B', state: 'front', windows: 1 }
    ]).map((a) => a.state), ['front', 'open']);
});
(0, node_test_1.default)('a result from the PC is checked', () => {
    strict_1.default.equal((0, runningApps_1.parseRunningResult)({ action: 'kill', id: 'a', ok: true, message: '' }), null);
    strict_1.default.equal((0, runningApps_1.parseRunningResult)({ action: 'close', id: 'a', ok: 'yes', message: '' }), null);
    strict_1.default.deepEqual((0, runningApps_1.parseRunningResult)({ action: 'close', id: 'a', ok: false, code: 'cooldown', message: 'Wait' }), { action: 'close', id: 'a', ok: false, code: 'cooldown', message: 'Wait' });
    strict_1.default.equal((0, runningApps_1.parseRunningResult)({ action: 'close', id: 'a', ok: false, code: 'bogus', message: 'x' })?.code, undefined);
});
(0, node_test_1.default)('icons: the first letter of the name goes on a tile', () => {
    strict_1.default.equal((0, runningApps_1.firstLetter)('word'), 'W');
    strict_1.default.equal((0, runningApps_1.firstLetter)('  Édit'), 'É');
    strict_1.default.equal((0, runningApps_1.firstLetter)(''), '?');
});
(0, node_test_1.default)('controls state: manage from running, the app list, results and errors', () => {
    let state = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'running',
        payload: { ids: ['a'], manage: { close: false } }
    });
    strict_1.default.deepEqual(state.runningManage, { close: false });
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'running.apps',
        payload: { apps: [app('a')], close: true }
    });
    strict_1.default.deepEqual(state.runningApps, [app('a')]);
    strict_1.default.deepEqual(state.runningManage, { close: true });
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'running.result',
        payload: { action: 'focus', id: 'a', ok: false, code: 'blocked', message: 'Kept back' }
    });
    strict_1.default.equal(state.runningResult?.code, 'blocked');
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'error',
        payload: { code: 'running_failed', message: 'Could not read' }
    });
    strict_1.default.equal(state.runningError, 'Could not read');
    state = (0, controlsState_1.reduceControlsMessage)(state, {
        type: 'running.apps',
        payload: { apps: [], close: true }
    });
    strict_1.default.equal(state.runningError, null);
});
(0, node_test_1.default)('an older PC that sends no manage clears it, and a dropped connection forgets everything', () => {
    const managed = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'running',
        payload: { ids: [], manage: { close: true } }
    });
    strict_1.default.deepEqual((0, controlsState_1.reduceControlsMessage)(managed, { type: 'running', payload: { ids: [] } }).runningManage, null);
    const dropped = (0, controlsState_1.dropRunningState)({
        ...managed,
        runningApps: [app('a')],
        runningResult: { action: 'focus', id: 'a', ok: true, message: 'x' },
        runningError: 'x'
    });
    strict_1.default.equal(dropped.runningManage, null);
    strict_1.default.equal(dropped.runningApps, null);
    strict_1.default.equal(dropped.runningResult, null);
    strict_1.default.equal(dropped.runningError, null);
});
(0, node_test_1.default)('the icon is looked up by appId, never by the program id', () => {
    const rows = (0, runningApps_1.buildRunningRows)([app('run:0123456789abcdef', { appId: 'word-id' }), app('run:fedcba9876543210')], { close: true }, []);
    strict_1.default.equal(rows[0].id, 'run:0123456789abcdef');
    strict_1.default.equal(rows[0].iconId, 'word-id');
    // Without a matching app in the PC's list the row has no icon to look up.
    strict_1.default.equal(rows[1].iconId, 'run:fedcba9876543210');
});
(0, node_test_1.default)('appId is kept when it is a short text and dropped otherwise', () => {
    const parsed = (0, runningApps_1.parseRunningApps)([
        { id: 'a', appId: 'word-id', name: 'A', state: 'open', windows: 1 },
        { id: 'b', appId: 42, name: 'B', state: 'open', windows: 1 },
        { id: 'c', appId: 'x'.repeat(129), name: 'C', state: 'open', windows: 1 }
    ]);
    strict_1.default.deepEqual(parsed, [
        { id: 'a', appId: 'word-id', name: 'A', state: 'open', windows: 1 },
        { id: 'b', name: 'B', state: 'open', windows: 1 },
        { id: 'c', name: 'C', state: 'open', windows: 1 }
    ]);
});
(0, node_test_1.default)('the unreachable notice tells the person to try again', () => {
    strict_1.default.equal(runningApps_1.UNREACHABLE_NOTICE, "Couldn't reach your PC. Try again.");
});
