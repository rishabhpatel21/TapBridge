import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LAUNCH_ANSWERS,
  addLaunchAnswer,
  applyRefusals,
  refusedTileIds,
  type LaunchAnswerEntry
} from '../src/services/sceneAnswers';
import { sceneNoticeTone } from '../src/services/launchNotice';
import { sceneResultMessage } from '../src/services/scenes';
import type { LauncherItem } from '../src/types/launcher';

const item = (id: string, name = id): LauncherItem => ({
  id,
  name,
  kind: 'app',
  target: id,
  icon: { set: 'Ionicons', name: 'apps', color: '#fff' }
});

const answer = (
  seq: number,
  requestId: string,
  outcome: 'accepted' | 'failed'
): LaunchAnswerEntry => ({
  seq,
  requestId,
  outcome
});

test('answers get rising sequence numbers and only the newest are kept', () => {
  let answers: LaunchAnswerEntry[] = [];
  for (let i = 0; i < MAX_LAUNCH_ANSWERS + 5; i += 1) {
    answers = addLaunchAnswer(answers, `r${i}`, 'accepted');
  }
  assert.equal(answers.length, MAX_LAUNCH_ANSWERS);
  assert.equal(answers[answers.length - 1].seq, MAX_LAUNCH_ANSWERS + 5);
  assert.equal(answers[0].requestId, 'r5');
});

test('only failed answers for this scene count as refused', () => {
  const requestItems = new Map([
    ['r1', 'a'],
    ['r2', 'b'],
    ['r3', 'c']
  ]);
  const answers = [
    answer(1, 'r1', 'accepted'),
    answer(2, 'r2', 'failed'),
    answer(3, 'other', 'failed')
  ];
  assert.deepEqual([...refusedTileIds(answers, requestItems)], ['b']);
});

test('no answers and no refusals change nothing', () => {
  const result = { launched: ['a', 'b'], failed: [] };
  assert.equal(applyRefusals(result, new Set()), result);
  assert.deepEqual([...refusedTileIds([], new Map([['r1', 'a']]))], []);
});

test('a refused tile moves from launched to failed and keeps the order', () => {
  const result = applyRefusals({ launched: ['a', 'b', 'c'], failed: ['d'] }, new Set(['b', 'c']));
  assert.deepEqual(result, { launched: ['a'], failed: ['d', 'b', 'c'] });
});

test('a scene where the PC refused a tile reads as a warning that names it', () => {
  const items = [item('a', 'Spotify'), item('b', 'Discord')];
  const result = applyRefusals({ launched: ['a', 'b'], failed: [] }, new Set(['b']));
  assert.equal(sceneResultMessage(result, items, 2), 'Launched 1 of 2. Failed: Discord');
  assert.equal(sceneNoticeTone(result, 2), 'warning');
});
