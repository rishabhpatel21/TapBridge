import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROBLEM_NOTICE_MS,
  dismissTarget,
  SUCCESS_NOTICE_MS,
  noticeDurationMs,
  sceneNoticeTone,
  withMoveProblems
} from '../src/services/launchNotice';

test('a scene where every tile launched is a success', () => {
  assert.equal(sceneNoticeTone({ launched: ['a', 'b', 'c', 'd', 'e'], failed: [] }, 5), 'success');
});

test('a scene with a failed tile is a warning', () => {
  assert.equal(sceneNoticeTone({ launched: ['a'], failed: ['b'] }, 2), 'warning');
});

test('a scene with a removed tile is a warning even though nothing failed', () => {
  assert.equal(sceneNoticeTone({ launched: ['a', 'b'], failed: [] }, 3), 'warning');
});

test('window move problems turn a success into a warning and leave other tones alone', () => {
  assert.equal(withMoveProblems('success', 0), 'success');
  assert.equal(withMoveProblems('success', 2), 'warning');
  assert.equal(withMoveProblems('error', 1), 'error');
});

test('success clears sooner than warnings and errors', () => {
  assert.equal(noticeDurationMs('success'), SUCCESS_NOTICE_MS);
  assert.equal(noticeDurationMs('warning'), PROBLEM_NOTICE_MS);
  assert.equal(noticeDurationMs('error'), PROBLEM_NOTICE_MS);
  assert.ok(SUCCESS_NOTICE_MS < PROBLEM_NOTICE_MS);
});

test('a scene warning stays a warning when later window moves all succeed', () => {
  const launchTone = sceneNoticeTone({ launched: ['a'], failed: [] }, 2);
  assert.equal(withMoveProblems(launchTone, 0), 'warning');
});

test('a clean scene becomes a warning as soon as a window move fails', () => {
  const launchTone = sceneNoticeTone({ launched: ['a', 'b'], failed: [] }, 2);
  assert.equal(withMoveProblems(launchTone, 1), 'warning');
});

test('closing the banner closes a notice first, so a failed launch behind it stays unseen', () => {
  assert.equal(dismissTarget(true), 'notice');
});

test('closing the banner dismisses the failed launch status only when it is what shows', () => {
  assert.equal(dismissTarget(false), 'status');
});
