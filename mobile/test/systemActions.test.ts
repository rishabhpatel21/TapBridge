import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SYSTEM_ACTIONS,
  SYSTEM_ACTION_LABELS,
  isPowerAction,
  isSystemAction,
  parseEnabledActions
} from '../src/services/systemActions';

test('the phone and the PC server know the same system actions', () => {
  const serverSource = fs.readFileSync(
    path.join(__dirname, '../../../pc-client/src/systemActions.ts'),
    'utf8'
  );
  const block = serverSource.match(/SYSTEM_ACTIONS = \[([\s\S]*?)\] as const/);
  assert.ok(block, 'server action list not found');
  const serverActions = [...block[1].matchAll(/'([a-z_.]+)'/g)].map((m) => m[1]);
  assert.deepEqual([...SYSTEM_ACTIONS], serverActions);
});

test('every action has a label and only lock and sleep count as power actions', () => {
  for (const action of SYSTEM_ACTIONS) assert.ok(SYSTEM_ACTION_LABELS[action].length > 0);
  assert.deepEqual(SYSTEM_ACTIONS.filter(isPowerAction), ['system.lock', 'system.sleep']);
});

test('parseEnabledActions keeps known actions, drops junk, and orders them', () => {
  assert.deepEqual(parseEnabledActions(['volume.up', 'media.next', 'rm -rf', 7, null]), [
    'media.next',
    'volume.up'
  ]);
  assert.deepEqual(parseEnabledActions('media.next'), []);
  assert.deepEqual(parseEnabledActions(undefined), []);
});

test('isSystemAction rejects look-alikes', () => {
  assert.equal(isSystemAction('media.next'), true);
  assert.equal(isSystemAction('media.next '), false);
  assert.equal(isSystemAction('system.shutdown'), false);
  assert.equal(isSystemAction(undefined), false);
});
