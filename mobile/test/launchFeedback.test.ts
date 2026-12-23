import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLaunchTracker,
  launchFeedbackFor,
  makeRequestId,
  MAX_REQUEST_ID_LENGTH,
  MAX_WAITING_LAUNCHES
} from '../src/services/launchFeedback';

test('an accepted launch ticks the tile that was waiting', () => {
  assert.deepEqual(launchFeedbackFor('tile-1', 'accepted'), { id: 'tile-1', result: 'accepted' });
});

test('a failed launch marks the tile that was waiting', () => {
  assert.deepEqual(launchFeedbackFor('tile-1', 'failed'), { id: 'tile-1', result: 'failed' });
});

test('an unknown answer, or an answer with nothing waiting, shows nothing', () => {
  assert.equal(launchFeedbackFor('tile-1', 'unknown'), null);
  assert.equal(launchFeedbackFor(null, 'accepted'), null);
  assert.equal(launchFeedbackFor('', 'failed'), null);
});

test('request ids are unique, short and made of plain characters', () => {
  const tracker = createLaunchTracker(() => 1_700_000_000_000);
  const ids = new Set(Array.from({ length: 50 }, () => tracker.begin('t')));
  assert.equal(ids.size, 50);
  for (const id of ids) {
    assert.ok(id.length > 0 && id.length <= MAX_REQUEST_ID_LENGTH);
    assert.match(id, /^[A-Za-z0-9_.:-]+$/);
  }
  assert.ok(makeRequestId(10 ** 12, 10 ** 15).length <= MAX_REQUEST_ID_LENGTH);
});

test('quick taps: each answer with an id goes to the tile that sent it, in any order', () => {
  const tracker = createLaunchTracker();
  const a = tracker.begin('tile-a');
  const b = tracker.begin('tile-b');
  assert.equal(tracker.take(a), 'tile-a');
  assert.equal(tracker.take(b), 'tile-b');
});

test('an answer for a launch that is unknown or already answered shows nothing', () => {
  const tracker = createLaunchTracker();
  const a = tracker.begin('tile-a');
  assert.equal(tracker.take('nope'), null);
  assert.equal(tracker.take(a), 'tile-a');
  assert.equal(tracker.take(a), null);
});

test('an answer without an id (older PC) goes to the tile tapped last that still waits', () => {
  const tracker = createLaunchTracker();
  tracker.begin('tile-a');
  tracker.begin('tile-b');
  assert.equal(tracker.take(undefined), 'tile-b');
  assert.equal(tracker.take(undefined), 'tile-a');
  assert.equal(tracker.take(undefined), null);
});

test('a scene launch with no tile is consumed without marking any tile', () => {
  const tracker = createLaunchTracker();
  tracker.begin('tile-a');
  const scene = tracker.begin('');
  assert.equal(launchFeedbackFor(tracker.take(scene), 'accepted'), null);
  assert.equal(tracker.take(undefined), 'tile-a');
});

test('only the newest waiting launches are remembered, and clear forgets them all', () => {
  const tracker = createLaunchTracker();
  const first = tracker.begin('first');
  for (let i = 0; i < MAX_WAITING_LAUNCHES; i += 1) tracker.begin(`t${i}`);
  assert.equal(tracker.take(first), null);
  tracker.clear();
  assert.equal(tracker.take(undefined), null);
});
