"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const obsPanel_1 = require("../src/services/obsPanel");
const state = (over = {}) => ({
    available: true,
    streaming: false,
    recording: false,
    currentScene: 'Gaming',
    scenes: ['Gaming', 'Talking'],
    inputs: [{ name: 'Mic', muted: false }],
    streamMs: null,
    recordMs: null,
    recordPaused: false,
    virtualCam: false,
    replayBuffer: false,
    micInput: 'Mic',
    ...over
});
(0, node_test_1.default)('only the stream toggle needs a confirmation, in both directions', () => {
    strict_1.default.equal((0, obsPanel_1.needsConfirm)('stream.toggle', state()), true);
    strict_1.default.equal((0, obsPanel_1.needsConfirm)('stream.toggle', state({ streaming: true })), true);
    strict_1.default.equal((0, obsPanel_1.needsConfirm)('stream.toggle', null), true);
    for (const action of [
        'record.toggle',
        'replay.save',
        'virtualcam.toggle',
        'scene.set',
        'mic.toggle'
    ]) {
        strict_1.default.equal((0, obsPanel_1.needsConfirm)(action, state()), false, action);
    }
});
(0, node_test_1.default)('the go live confirmation names the scene viewers will see', () => {
    strict_1.default.deepEqual((0, obsPanel_1.streamConfirmCopy)(state()), {
        title: 'Go live?',
        body: 'OBS will start streaming now. Viewers will see your current scene: Gaming.',
        confirmLabel: 'Go live',
        tone: 'default'
    });
});
(0, node_test_1.default)('the go live confirmation leaves out an unknown scene', () => {
    for (const scene of [state({ currentScene: '' }), null]) {
        strict_1.default.equal((0, obsPanel_1.streamConfirmCopy)(scene).body, 'OBS will start streaming now.');
    }
});
(0, node_test_1.default)('the end stream confirmation warns that viewers are disconnected', () => {
    strict_1.default.deepEqual((0, obsPanel_1.streamConfirmCopy)(state({ streaming: true })), {
        title: 'End stream?',
        body: 'OBS will stop streaming now. Your viewers will be disconnected.',
        confirmLabel: 'End stream',
        tone: 'danger'
    });
});
(0, node_test_1.default)('each reason says what is wrong and where to fix it', () => {
    strict_1.default.deepEqual((0, obsPanel_1.describeObsReason)('not_running'), {
        title: "OBS isn't running",
        body: 'Open OBS and turn on Tools > WebSocket Server Settings > Enable WebSocket server. Then enter its password in TapBridge on your PC.'
    });
    strict_1.default.deepEqual((0, obsPanel_1.describeObsReason)('disabled'), {
        title: 'OBS control is off',
        body: 'Turn on Control OBS from phones in TapBridge Settings > OBS Studio on your PC.'
    });
    strict_1.default.deepEqual((0, obsPanel_1.describeObsReason)('auth_failed'), {
        title: 'OBS refused the password',
        body: 'Update it in TapBridge Settings > OBS Studio on your PC.'
    });
});
(0, node_test_1.default)('a PC that cannot do OBS yet is told to update', () => {
    strict_1.default.deepEqual(obsPanel_1.UNSUPPORTED_COPY, {
        title: 'Update TapBridge on your PC',
        body: 'OBS controls need a newer version of the TapBridge app on your PC.'
    });
});
(0, node_test_1.default)('the unavailable card picks a picture that matches why', () => {
    strict_1.default.equal((0, obsPanel_1.unavailableIcon)({ kind: 'unavailable', reason: 'not_running' }), 'plug');
    strict_1.default.equal((0, obsPanel_1.unavailableIcon)({ kind: 'unavailable', reason: 'disabled' }), 'plug');
    strict_1.default.equal((0, obsPanel_1.unavailableIcon)({ kind: 'unavailable', reason: 'auth_failed' }), 'lock');
    strict_1.default.equal((0, obsPanel_1.unavailableIcon)({ kind: 'unsupported' }), 'monitor');
});
(0, node_test_1.default)('durations read as HH:MM:SS and are never negative', () => {
    strict_1.default.equal((0, obsPanel_1.formatDuration)(0), '00:00:00');
    strict_1.default.equal((0, obsPanel_1.formatDuration)(999), '00:00:00');
    strict_1.default.equal((0, obsPanel_1.formatDuration)(61_000), '00:01:01');
    strict_1.default.equal((0, obsPanel_1.formatDuration)(3_725_000), '01:02:05');
    strict_1.default.equal((0, obsPanel_1.formatDuration)(100 * 3_600_000), '100:00:00');
    for (const bad of [-1, Number.NaN, Infinity, null, undefined]) {
        strict_1.default.equal((0, obsPanel_1.formatDuration)(bad), '00:00:00', String(bad));
    }
});
(0, node_test_1.default)('a reported duration moves on with local time between polls', () => {
    const input = { reportedMs: 10_000, receivedAt: 1_000, active: true };
    strict_1.default.equal((0, obsPanel_1.runningMs)({ ...input, now: 1_000 }), 10_000);
    strict_1.default.equal((0, obsPanel_1.runningMs)({ ...input, now: 3_500 }), 12_500);
});
(0, node_test_1.default)('a duration never runs backwards, while stopped, paused or unknown', () => {
    const input = { reportedMs: 10_000, receivedAt: 5_000, active: true };
    strict_1.default.equal((0, obsPanel_1.runningMs)({ ...input, now: 4_000 }), 10_000, 'clock went back');
    strict_1.default.equal((0, obsPanel_1.runningMs)({ ...input, now: 9_000, active: false }), null);
    strict_1.default.equal((0, obsPanel_1.runningMs)({ ...input, now: 9_000, paused: true }), 10_000);
    strict_1.default.equal((0, obsPanel_1.runningMs)({ ...input, now: 9_000, reportedMs: null }), null);
    strict_1.default.equal((0, obsPanel_1.runningMs)({ ...input, now: 9_000, reportedMs: -5 }), null);
});
(0, node_test_1.default)('the mic needs a named input that is in the list', () => {
    strict_1.default.deepEqual((0, obsPanel_1.micOf)(state({ inputs: [{ name: 'Mic', muted: true }] })), {
        name: 'Mic',
        muted: true
    });
    strict_1.default.equal((0, obsPanel_1.micOf)(state({ micInput: null })), null);
    strict_1.default.equal((0, obsPanel_1.micOf)(state({ micInput: 'Gone' })), null);
});
(0, node_test_1.default)('polling needs the OBS side open, a connection, an active app and a first answer', () => {
    const ready = { connected: true, appActive: true, answered: true };
    strict_1.default.equal((0, obsPanel_1.shouldPollObs)(ready), true);
    strict_1.default.equal((0, obsPanel_1.shouldPollObs)({ ...ready, connected: false }), false);
    strict_1.default.equal((0, obsPanel_1.shouldPollObs)({ ...ready, appActive: false }), false);
    strict_1.default.equal((0, obsPanel_1.shouldPollObs)({ ...ready, answered: false }), false);
});
(0, node_test_1.default)('the view is loading, then unsupported if no usable answer comes in time', () => {
    strict_1.default.deepEqual((0, obsPanel_1.deriveObsView)(null, false), { kind: 'loading' });
    strict_1.default.deepEqual((0, obsPanel_1.deriveObsView)(null, true), { kind: 'unsupported' });
});
(0, node_test_1.default)('an unavailable answer is shown with its reason, defaulting to not running', () => {
    strict_1.default.deepEqual((0, obsPanel_1.deriveObsView)(state({ available: false, reason: 'disabled' }), false), {
        kind: 'unavailable',
        reason: 'disabled'
    });
    strict_1.default.deepEqual((0, obsPanel_1.deriveObsView)(state({ available: false }), false), {
        kind: 'unavailable',
        reason: 'not_running'
    });
    const live = state();
    strict_1.default.deepEqual((0, obsPanel_1.deriveObsView)(live, true), { kind: 'live', state: live });
});
(0, node_test_1.default)('the stream sheet closes when the stream changes or the connection goes', () => {
    strict_1.default.equal((0, obsPanel_1.shouldCloseConfirm)(false, state(), true), false);
    strict_1.default.equal((0, obsPanel_1.shouldCloseConfirm)(true, state({ streaming: true }), true), false);
    strict_1.default.equal((0, obsPanel_1.shouldCloseConfirm)(false, state({ streaming: true }), true), true);
    strict_1.default.equal((0, obsPanel_1.shouldCloseConfirm)(true, state({ streaming: false }), true), true);
    strict_1.default.equal((0, obsPanel_1.shouldCloseConfirm)(false, state(), false), true);
    strict_1.default.equal((0, obsPanel_1.shouldCloseConfirm)(false, null, true), true);
    strict_1.default.equal((0, obsPanel_1.shouldCloseConfirm)(false, state({ available: false }), true), true);
});
(0, node_test_1.default)('a tapped action is pending and further taps on it are ignored', () => {
    const tapped = (0, obsPanel_1.obsUiReducer)(obsPanel_1.INITIAL_OBS_UI, { type: 'tap', action: 'record.toggle', now: 1_000 });
    strict_1.default.equal((0, obsPanel_1.canTap)(obsPanel_1.INITIAL_OBS_UI, 'record.toggle', 1_000), true);
    strict_1.default.equal((0, obsPanel_1.canTap)(tapped, 'record.toggle', 2_000), false);
    strict_1.default.equal((0, obsPanel_1.canTap)(tapped, 'stream.toggle', 2_000), true);
    const again = (0, obsPanel_1.obsUiReducer)(tapped, { type: 'tap', action: 'record.toggle', now: 2_000 });
    strict_1.default.equal(again, tapped);
});
(0, node_test_1.default)('a scene tap remembers which scene is switching', () => {
    const tapped = (0, obsPanel_1.obsUiReducer)(obsPanel_1.INITIAL_OBS_UI, {
        type: 'tap',
        action: 'scene.set',
        target: 'Talking',
        now: 1_000
    });
    strict_1.default.equal(tapped.pending['scene.set']?.target, 'Talking');
});
(0, node_test_1.default)('the PC confirming an action ends only that pending action', () => {
    let ui = (0, obsPanel_1.obsUiReducer)(obsPanel_1.INITIAL_OBS_UI, { type: 'tap', action: 'record.toggle', now: 0 });
    ui = (0, obsPanel_1.obsUiReducer)(ui, { type: 'tap', action: 'mic.toggle', target: 'Mic', now: 0 });
    ui = (0, obsPanel_1.obsUiReducer)(ui, { type: 'result', action: 'record.toggle', now: 100 });
    strict_1.default.equal((0, obsPanel_1.canTap)(ui, 'record.toggle', 100), true);
    strict_1.default.equal((0, obsPanel_1.canTap)(ui, 'mic.toggle', 100), false);
    strict_1.default.equal(ui.notice, null);
});
(0, node_test_1.default)('a confirmed replay shows a short notice', () => {
    const ui = (0, obsPanel_1.obsUiReducer)(obsPanel_1.INITIAL_OBS_UI, { type: 'result', action: 'replay.save', now: 1_000 });
    strict_1.default.deepEqual(ui.notice, { text: 'Replay saved', kind: 'info', until: 1_000 + obsPanel_1.OBS_NOTICE_MS });
});
(0, node_test_1.default)('an OBS error ends every pending action and shows as a notice', () => {
    let ui = (0, obsPanel_1.obsUiReducer)(obsPanel_1.INITIAL_OBS_UI, { type: 'tap', action: 'record.toggle', now: 0 });
    ui = (0, obsPanel_1.obsUiReducer)(ui, { type: 'tap', action: 'stream.toggle', now: 0 });
    ui = (0, obsPanel_1.obsUiReducer)(ui, { type: 'error', message: 'Please wait', now: 500 });
    strict_1.default.deepEqual(ui.pending, {});
    strict_1.default.deepEqual(ui.notice, { text: 'Please wait', kind: 'error', until: 500 + obsPanel_1.OBS_NOTICE_MS });
});
(0, node_test_1.default)('a disconnect clears the pending actions and the notice', () => {
    let ui = (0, obsPanel_1.obsUiReducer)(obsPanel_1.INITIAL_OBS_UI, { type: 'tap', action: 'record.toggle', now: 0 });
    ui = (0, obsPanel_1.obsUiReducer)(ui, { type: 'error', message: 'x', now: 0 });
    strict_1.default.deepEqual((0, obsPanel_1.obsUiReducer)(ui, { type: 'disconnect' }), obsPanel_1.INITIAL_OBS_UI);
});
(0, node_test_1.default)('a pending action times out after 8 seconds', () => {
    const ui = (0, obsPanel_1.obsUiReducer)(obsPanel_1.INITIAL_OBS_UI, { type: 'tap', action: 'record.toggle', now: 1_000 });
    strict_1.default.equal((0, obsPanel_1.canTap)(ui, 'record.toggle', 1_000 + obsPanel_1.OBS_PENDING_TIMEOUT_MS - 1), false);
    strict_1.default.equal((0, obsPanel_1.canTap)(ui, 'record.toggle', 1_000 + obsPanel_1.OBS_PENDING_TIMEOUT_MS), true);
    strict_1.default.equal((0, obsPanel_1.obsUiReducer)(ui, { type: 'tick', now: 1_000 + 1_000 }), ui, 'nothing expired');
    const late = (0, obsPanel_1.obsUiReducer)(ui, { type: 'tick', now: 1_000 + obsPanel_1.OBS_PENDING_TIMEOUT_MS });
    strict_1.default.deepEqual(late.pending, {});
});
(0, node_test_1.default)('a notice goes after 5 seconds and takes nothing else with it', () => {
    let ui = (0, obsPanel_1.obsUiReducer)(obsPanel_1.INITIAL_OBS_UI, { type: 'error', message: 'x', now: 1_000 });
    ui = (0, obsPanel_1.obsUiReducer)(ui, { type: 'tap', action: 'record.toggle', now: 1_500 });
    strict_1.default.equal((0, obsPanel_1.obsUiReducer)(ui, { type: 'tick', now: 1_000 + obsPanel_1.OBS_NOTICE_MS - 1 }), ui);
    const later = (0, obsPanel_1.obsUiReducer)(ui, { type: 'tick', now: 1_000 + obsPanel_1.OBS_NOTICE_MS });
    strict_1.default.equal(later.notice, null);
    strict_1.default.equal((0, obsPanel_1.canTap)(later, 'record.toggle', 1_000 + obsPanel_1.OBS_NOTICE_MS), false);
});
(0, node_test_1.default)('only an unconfirmed action asks for a fresh state', () => {
    strict_1.default.equal((0, obsPanel_1.shouldRefreshAfterError)('obs_unconfirmed'), true);
    strict_1.default.equal((0, obsPanel_1.shouldRefreshAfterError)('obs_failed'), false);
    strict_1.default.equal((0, obsPanel_1.shouldRefreshAfterError)(undefined), false);
});
(0, node_test_1.default)('an automatic ask is only sent while none is unanswered', () => {
    const first = (0, obsPanel_1.decideObsAsk)(obsPanel_1.INITIAL_OBS_ASKS, 'auto', 1_000);
    strict_1.default.equal(first.send, true);
    // Five panel opens in a row on an old PC: only the first reaches it.
    let tracker = first.tracker;
    for (let i = 0; i < 4; i += 1) {
        const next = (0, obsPanel_1.decideObsAsk)(tracker, 'auto', 2_000 + i);
        strict_1.default.equal(next.send, false);
        tracker = next.tracker;
    }
    strict_1.default.equal(tracker.unanswered, 1);
});
(0, node_test_1.default)('Try again sends at most two more asks per connection, then nothing', () => {
    let tracker = (0, obsPanel_1.decideObsAsk)(obsPanel_1.INITIAL_OBS_ASKS, 'auto', 0).tracker;
    let sent = 0;
    for (let i = 0; i < 6; i += 1) {
        const next = (0, obsPanel_1.decideObsAsk)(tracker, 'retry', 10_000 + i);
        if (next.send)
            sent += 1;
        tracker = next.tracker;
    }
    strict_1.default.equal(sent, obsPanel_1.OBS_MAX_RETRIES_PER_CONNECTION);
    strict_1.default.ok(tracker.unanswered < 5, 'stays under the old PC limit of 5');
});
(0, node_test_1.default)('a PC that never answers never gets 5 asks, across opens and retries', () => {
    let tracker = obsPanel_1.INITIAL_OBS_ASKS;
    let sent = 0;
    const kinds = ['auto', 'auto', 'retry', 'auto', 'auto', 'retry', 'retry', 'auto'];
    kinds.forEach((kind, i) => {
        const next = (0, obsPanel_1.decideObsAsk)(tracker, kind, i * 100);
        if (next.send)
            sent += 1;
        tracker = next.tracker;
    });
    strict_1.default.equal(sent, 3);
});
(0, node_test_1.default)('an answer or a disconnect starts the asking over', () => {
    let tracker = (0, obsPanel_1.decideObsAsk)(obsPanel_1.INITIAL_OBS_ASKS, 'auto', 0).tracker;
    tracker = (0, obsPanel_1.decideObsAsk)(tracker, 'retry', 1).tracker;
    tracker = (0, obsPanel_1.decideObsAsk)(tracker, 'retry', 2).tracker;
    strict_1.default.equal((0, obsPanel_1.decideObsAsk)(tracker, 'retry', 3).send, false);
    const fresh = (0, obsPanel_1.resetObsAsks)();
    strict_1.default.deepEqual(fresh, obsPanel_1.INITIAL_OBS_ASKS);
    strict_1.default.equal((0, obsPanel_1.decideObsAsk)(fresh, 'auto', 4).send, true);
    strict_1.default.equal((0, obsPanel_1.decideObsAsk)(fresh, 'retry', 4).send, true);
});
(0, node_test_1.default)('an ask that waited five seconds unanswered means the PC is too old', () => {
    const tracker = (0, obsPanel_1.decideObsAsk)(obsPanel_1.INITIAL_OBS_ASKS, 'auto', 1_000).tracker;
    strict_1.default.equal((0, obsPanel_1.hasWaitedOutObsAsk)(obsPanel_1.INITIAL_OBS_ASKS, 99_000), false);
    strict_1.default.equal((0, obsPanel_1.hasWaitedOutObsAsk)(tracker, 1_000 + obsPanel_1.OBS_FIRST_ANSWER_WAIT_MS - 1), false);
    strict_1.default.equal((0, obsPanel_1.hasWaitedOutObsAsk)(tracker, 1_000 + obsPanel_1.OBS_FIRST_ANSWER_WAIT_MS), true);
    // The wait counts from the first unanswered ask, not from later ones.
    const later = (0, obsPanel_1.decideObsAsk)(tracker, 'retry', 4_000).tracker;
    strict_1.default.equal((0, obsPanel_1.hasWaitedOutObsAsk)(later, 1_000 + obsPanel_1.OBS_FIRST_ANSWER_WAIT_MS), true);
    strict_1.default.equal((0, obsPanel_1.hasWaitedOutObsAsk)((0, obsPanel_1.resetObsAsks)(), 99_000), false);
});
