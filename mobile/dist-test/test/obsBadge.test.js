"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const obsBadge_1 = require("../src/services/obsBadge");
const state = (overrides = {}) => ({
    available: true,
    streaming: false,
    recording: false,
    currentScene: 'Game',
    scenes: ['Game'],
    inputs: [],
    streamMs: null,
    recordMs: null,
    recordPaused: false,
    virtualCam: null,
    replayBuffer: null,
    micInput: null,
    ...overrides
});
const HOUR = 3_600_000;
const MIN = 60_000;
const SEC = 1_000;
const clock = { receivedAt: 1_000, now: 1_000 };
(0, node_test_1.default)('the time has no leading zero on the hours', () => {
    strict_1.default.equal((0, obsBadge_1.formatBadgeTime)(HOUR + 24 * MIN + 8 * SEC), '1:24:08');
    strict_1.default.equal((0, obsBadge_1.formatBadgeTime)(12 * MIN + 40 * SEC), '0:12:40');
    strict_1.default.equal((0, obsBadge_1.formatBadgeTime)(0), '0:00:00');
    strict_1.default.equal((0, obsBadge_1.formatBadgeTime)(10 * HOUR + 5 * SEC), '10:00:05');
    strict_1.default.equal((0, obsBadge_1.formatBadgeTime)(Number.NaN), '0:00:00');
    strict_1.default.equal((0, obsBadge_1.formatBadgeTime)(-5), '0:00:00');
    strict_1.default.equal((0, obsBadge_1.formatBadgeTime)(null), '0:00:00');
});
(0, node_test_1.default)('the badge shows live, recording, both, or nothing', () => {
    const live = state({ streaming: true, streamMs: HOUR + 24 * MIN + 8 * SEC });
    strict_1.default.equal((0, obsBadge_1.badgeInfo)(live, clock).live, 'LIVE 1:24:08');
    strict_1.default.equal((0, obsBadge_1.badgeInfo)(live, clock).rec, null);
    const rec = state({ recording: true, recordMs: 12 * MIN + 40 * SEC });
    strict_1.default.equal((0, obsBadge_1.badgeInfo)(rec, clock).rec, 'REC 0:12:40');
    strict_1.default.equal((0, obsBadge_1.badgeInfo)(rec, clock).live, null);
    const both = state({ ...live, recording: true, recordMs: 12 * MIN + 40 * SEC });
    const info = (0, obsBadge_1.badgeInfo)(both, clock);
    strict_1.default.deepEqual([info.live, info.rec], ['LIVE 1:24:08', 'REC 0:12:40']);
    strict_1.default.equal((0, obsBadge_1.hasBadge)(info), true);
    strict_1.default.deepEqual((0, obsBadge_1.badgeInfo)(state(), clock), obsBadge_1.NO_BADGE);
    strict_1.default.equal((0, obsBadge_1.hasBadge)(obsBadge_1.NO_BADGE), false);
    strict_1.default.deepEqual((0, obsBadge_1.badgeInfo)(null, clock), obsBadge_1.NO_BADGE);
    strict_1.default.deepEqual((0, obsBadge_1.badgeInfo)(state({ available: false, reason: 'not_running' }), clock), obsBadge_1.NO_BADGE);
});
(0, node_test_1.default)('the time moves on between answers, and a pause or a missing time holds it', () => {
    const live = state({ streaming: true, streamMs: 10 * SEC });
    strict_1.default.equal((0, obsBadge_1.badgeInfo)(live, { receivedAt: 1_000, now: 6_000 }).live, 'LIVE 0:00:15');
    strict_1.default.equal((0, obsBadge_1.badgeInfo)(live, { receivedAt: 6_000, now: 1_000 }).live, 'LIVE 0:00:10');
    const paused = state({ recording: true, recordPaused: true, recordMs: 10 * SEC });
    strict_1.default.equal((0, obsBadge_1.badgeInfo)(paused, { receivedAt: 1_000, now: 61_000 }).rec, 'REC 0:00:10');
    const noTime = state({ streaming: true, streamMs: null, recording: true, recordMs: null });
    const info = (0, obsBadge_1.badgeInfo)(noTime, clock);
    strict_1.default.deepEqual([info.live, info.rec], ['LIVE', 'REC']);
});
(0, node_test_1.default)('a screen reader hears how long, and that it opens OBS controls', () => {
    const live = (0, obsBadge_1.badgeInfo)(state({ streaming: true, streamMs: HOUR + 24 * MIN + 8 * SEC }), clock);
    strict_1.default.equal((0, obsBadge_1.badgeLabel)(live), 'Live for 1 hour 24 minutes. Open OBS controls');
    const rec = (0, obsBadge_1.badgeInfo)(state({ recording: true, recordMs: 12 * MIN }), clock);
    strict_1.default.equal((0, obsBadge_1.badgeLabel)(rec), 'Recording for 12 minutes. Open OBS controls');
    const both = (0, obsBadge_1.badgeInfo)(state({ streaming: true, streamMs: 2 * HOUR, recording: true, recordMs: 30 * SEC }), clock);
    strict_1.default.equal((0, obsBadge_1.badgeLabel)(both), 'Live for 2 hours, Recording for less than a minute. Open OBS controls');
    strict_1.default.equal((0, obsBadge_1.describeSpan)(HOUR), '1 hour');
    strict_1.default.equal((0, obsBadge_1.describeSpan)(MIN), '1 minute');
    strict_1.default.equal((0, obsBadge_1.describeSpan)(null), 'a moment');
});
const here = { connected: true, appActive: true, homeVisible: true };
(0, node_test_1.default)('Home asks once per connection, only while it is on screen and the app is in front', () => {
    strict_1.default.equal((0, obsBadge_1.shouldAskBadge)({ ...here, askedThisConnection: false }), true);
    strict_1.default.equal((0, obsBadge_1.shouldAskBadge)({ ...here, askedThisConnection: true }), false);
    strict_1.default.equal((0, obsBadge_1.shouldAskBadge)({ ...here, connected: false, askedThisConnection: false }), false);
    strict_1.default.equal((0, obsBadge_1.shouldAskBadge)({ ...here, appActive: false, askedThisConnection: false }), false);
    strict_1.default.equal((0, obsBadge_1.shouldAskBadge)({ ...here, homeVisible: false, askedThisConnection: false }), false);
});
(0, node_test_1.default)('polling every 10 seconds needs an answer, OBS control on, Home visible and nothing else polling', () => {
    const ok = { ...here, answered: true, controlOn: true, panelPolling: false };
    strict_1.default.equal(obsBadge_1.BADGE_POLL_INTERVAL_MS, 10_000);
    strict_1.default.equal((0, obsBadge_1.shouldPollBadge)(ok), true);
    strict_1.default.equal((0, obsBadge_1.shouldPollBadge)({ ...ok, answered: false }), false);
    strict_1.default.equal((0, obsBadge_1.shouldPollBadge)({ ...ok, controlOn: false }), false);
    strict_1.default.equal((0, obsBadge_1.shouldPollBadge)({ ...ok, panelPolling: true }), false);
    strict_1.default.equal((0, obsBadge_1.shouldPollBadge)({ ...ok, homeVisible: false }), false);
    strict_1.default.equal((0, obsBadge_1.shouldPollBadge)({ ...ok, appActive: false }), false);
    strict_1.default.equal((0, obsBadge_1.shouldPollBadge)({ ...ok, connected: false }), false);
});
(0, node_test_1.default)('OBS control counts as on unless the PC says it is turned off', () => {
    strict_1.default.equal((0, obsBadge_1.isObsControlOn)(null), false);
    strict_1.default.equal((0, obsBadge_1.isObsControlOn)(state()), true);
    strict_1.default.equal((0, obsBadge_1.isObsControlOn)(state({ available: false, reason: 'not_running' })), true);
    strict_1.default.equal((0, obsBadge_1.isObsControlOn)(state({ available: false, reason: 'disabled' })), false);
});
(0, node_test_1.default)('coming back asks at once when the last answer is older than 10 seconds', () => {
    const base = { polling: true, answered: true, lastAnswerAt: 1_000, now: 1_000 + 10_001 };
    strict_1.default.equal((0, obsBadge_1.shouldAskOnResume)(base), true);
    strict_1.default.equal((0, obsBadge_1.shouldAskOnResume)({ ...base, now: 1_000 + 10_000 }), false);
    strict_1.default.equal((0, obsBadge_1.shouldAskOnResume)({ ...base, now: 1_500 }), false);
    strict_1.default.equal((0, obsBadge_1.shouldAskOnResume)({ ...base, polling: false }), false);
    // Before the PC has answered for the first time, only the one tracked ask goes out.
    strict_1.default.equal((0, obsBadge_1.shouldAskOnResume)({ ...base, answered: false }), false);
    strict_1.default.equal((0, obsBadge_1.shouldAskOnResume)({ ...base, lastAnswerAt: null }), false);
});
(0, node_test_1.default)('the badge polls on the Media tab and Home, but not while the OBS panel polls itself', () => {
    const ok = { ...here, answered: true, controlOn: true, panelPolling: false };
    strict_1.default.equal((0, obsBadge_1.shouldPollBadge)(ok), true);
    strict_1.default.equal((0, obsBadge_1.shouldPollBadge)({ ...ok, panelPolling: true }), false);
});
