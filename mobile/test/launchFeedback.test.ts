import test from 'node:test';
import assert from 'node:assert/strict';
import { launchFeedbackFor } from '../src/services/launchFeedback';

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
