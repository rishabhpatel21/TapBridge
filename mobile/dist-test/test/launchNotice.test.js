"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const launchNotice_1 = require("../src/services/launchNotice");
(0, node_test_1.default)('a scene where every tile launched is a success', () => {
    strict_1.default.equal((0, launchNotice_1.sceneNoticeTone)({ launched: ['a', 'b', 'c', 'd', 'e'], failed: [] }, 5), 'success');
});
(0, node_test_1.default)('a scene with a failed tile is a warning', () => {
    strict_1.default.equal((0, launchNotice_1.sceneNoticeTone)({ launched: ['a'], failed: ['b'] }, 2), 'warning');
});
(0, node_test_1.default)('a scene with a removed tile is a warning even though nothing failed', () => {
    strict_1.default.equal((0, launchNotice_1.sceneNoticeTone)({ launched: ['a', 'b'], failed: [] }, 3), 'warning');
});
(0, node_test_1.default)('window move problems turn a success into a warning and leave other tones alone', () => {
    strict_1.default.equal((0, launchNotice_1.withMoveProblems)('success', 0), 'success');
    strict_1.default.equal((0, launchNotice_1.withMoveProblems)('success', 2), 'warning');
    strict_1.default.equal((0, launchNotice_1.withMoveProblems)('error', 1), 'error');
});
(0, node_test_1.default)('success clears sooner than warnings and errors', () => {
    strict_1.default.equal((0, launchNotice_1.noticeDurationMs)('success'), launchNotice_1.SUCCESS_NOTICE_MS);
    strict_1.default.equal((0, launchNotice_1.noticeDurationMs)('warning'), launchNotice_1.PROBLEM_NOTICE_MS);
    strict_1.default.equal((0, launchNotice_1.noticeDurationMs)('error'), launchNotice_1.PROBLEM_NOTICE_MS);
    strict_1.default.ok(launchNotice_1.SUCCESS_NOTICE_MS < launchNotice_1.PROBLEM_NOTICE_MS);
});
(0, node_test_1.default)('a scene warning stays a warning when later window moves all succeed', () => {
    const launchTone = (0, launchNotice_1.sceneNoticeTone)({ launched: ['a'], failed: [] }, 2);
    strict_1.default.equal((0, launchNotice_1.withMoveProblems)(launchTone, 0), 'warning');
});
(0, node_test_1.default)('a clean scene becomes a warning as soon as a window move fails', () => {
    const launchTone = (0, launchNotice_1.sceneNoticeTone)({ launched: ['a', 'b'], failed: [] }, 2);
    strict_1.default.equal((0, launchNotice_1.withMoveProblems)(launchTone, 1), 'warning');
});
(0, node_test_1.default)('closing the banner closes a notice first, so a failed launch behind it stays unseen', () => {
    strict_1.default.equal((0, launchNotice_1.dismissTarget)(true), 'notice');
});
(0, node_test_1.default)('closing the banner dismisses the failed launch status only when it is what shows', () => {
    strict_1.default.equal((0, launchNotice_1.dismissTarget)(false), 'status');
});
