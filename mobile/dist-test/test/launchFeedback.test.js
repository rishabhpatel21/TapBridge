"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const launchFeedback_1 = require("../src/services/launchFeedback");
(0, node_test_1.default)('an accepted launch ticks the tile that was waiting', () => {
    strict_1.default.deepEqual((0, launchFeedback_1.launchFeedbackFor)('tile-1', 'accepted'), { id: 'tile-1', result: 'accepted' });
});
(0, node_test_1.default)('a failed launch marks the tile that was waiting', () => {
    strict_1.default.deepEqual((0, launchFeedback_1.launchFeedbackFor)('tile-1', 'failed'), { id: 'tile-1', result: 'failed' });
});
(0, node_test_1.default)('an unknown answer, or an answer with nothing waiting, shows nothing', () => {
    strict_1.default.equal((0, launchFeedback_1.launchFeedbackFor)('tile-1', 'unknown'), null);
    strict_1.default.equal((0, launchFeedback_1.launchFeedbackFor)(null, 'accepted'), null);
    strict_1.default.equal((0, launchFeedback_1.launchFeedbackFor)('', 'failed'), null);
});
(0, node_test_1.default)('request ids are unique, short and made of plain characters', () => {
    const tracker = (0, launchFeedback_1.createLaunchTracker)(() => 1_700_000_000_000);
    const ids = new Set(Array.from({ length: 50 }, () => tracker.begin('t')));
    strict_1.default.equal(ids.size, 50);
    for (const id of ids) {
        strict_1.default.ok(id.length > 0 && id.length <= launchFeedback_1.MAX_REQUEST_ID_LENGTH);
        strict_1.default.match(id, /^[A-Za-z0-9_.:-]+$/);
    }
    strict_1.default.ok((0, launchFeedback_1.makeRequestId)(10 ** 12, 10 ** 15).length <= launchFeedback_1.MAX_REQUEST_ID_LENGTH);
});
(0, node_test_1.default)('quick taps: each answer with an id goes to the tile that sent it, in any order', () => {
    const tracker = (0, launchFeedback_1.createLaunchTracker)();
    const a = tracker.begin('tile-a');
    const b = tracker.begin('tile-b');
    strict_1.default.equal(tracker.take(a), 'tile-a');
    strict_1.default.equal(tracker.take(b), 'tile-b');
});
(0, node_test_1.default)('an answer for a launch that is unknown or already answered shows nothing', () => {
    const tracker = (0, launchFeedback_1.createLaunchTracker)();
    const a = tracker.begin('tile-a');
    strict_1.default.equal(tracker.take('nope'), null);
    strict_1.default.equal(tracker.take(a), 'tile-a');
    strict_1.default.equal(tracker.take(a), null);
});
(0, node_test_1.default)('an answer without an id (older PC) goes to the tile tapped last that still waits', () => {
    const tracker = (0, launchFeedback_1.createLaunchTracker)();
    tracker.begin('tile-a');
    tracker.begin('tile-b');
    strict_1.default.equal(tracker.take(undefined), 'tile-b');
    strict_1.default.equal(tracker.take(undefined), 'tile-a');
    strict_1.default.equal(tracker.take(undefined), null);
});
(0, node_test_1.default)('a scene launch with no tile is consumed without marking any tile', () => {
    const tracker = (0, launchFeedback_1.createLaunchTracker)();
    tracker.begin('tile-a');
    const scene = tracker.begin('');
    strict_1.default.equal((0, launchFeedback_1.launchFeedbackFor)(tracker.take(scene), 'accepted'), null);
    strict_1.default.equal(tracker.take(undefined), 'tile-a');
});
(0, node_test_1.default)('only the newest waiting launches are remembered, and clear forgets them all', () => {
    const tracker = (0, launchFeedback_1.createLaunchTracker)();
    const first = tracker.begin('first');
    for (let i = 0; i < launchFeedback_1.MAX_WAITING_LAUNCHES; i += 1)
        tracker.begin(`t${i}`);
    strict_1.default.equal(tracker.take(first), null);
    tracker.clear();
    strict_1.default.equal(tracker.take(undefined), null);
});
