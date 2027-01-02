"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dismissTarget = exports.withMoveProblems = exports.sceneNoticeTone = exports.noticeDurationMs = exports.PROBLEM_NOTICE_MS = exports.SUCCESS_NOTICE_MS = void 0;
exports.SUCCESS_NOTICE_MS = 4_000;
exports.PROBLEM_NOTICE_MS = 8_000;
/** Success clears quickly. Warnings and errors stay longer so they can be read. */
const noticeDurationMs = (tone) => tone === 'success' ? exports.SUCCESS_NOTICE_MS : exports.PROBLEM_NOTICE_MS;
exports.noticeDurationMs = noticeDurationMs;
/** A scene is a success only when every tile launched and nothing was left out or failed. */
const sceneNoticeTone = (result, total) => result.failed.length === 0 && result.launched.length === total ? 'success' : 'warning';
exports.sceneNoticeTone = sceneNoticeTone;
/** A scene that launched cleanly but could not place every window is still worth a second look. */
const withMoveProblems = (tone, moveProblems) => tone === 'success' && moveProblems > 0 ? 'warning' : tone;
exports.withMoveProblems = withMoveProblems;
/** A notice covers a failed launch status, so closing the banner closes the notice first. The
 * status is dismissed only when it is what the banner shows. */
const dismissTarget = (hasNotice) => hasNotice ? 'notice' : 'status';
exports.dismissTarget = dismissTarget;
