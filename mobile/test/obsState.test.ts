import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_CONTROLS_STATE, reduceControlsMessage } from '../src/services/controlsState';
import { ObsState, parseObsState } from '../src/services/obsState';

const live: ObsState = {
  available: true,
  streaming: true,
  recording: false,
  currentScene: 'Game',
  scenes: ['Game', 'Break'],
  inputs: [{ name: 'Mic', muted: true }]
};

test('an OBS state from the PC is stored and clears the last OBS error', () => {
  const next = reduceControlsMessage(
    { ...INITIAL_CONTROLS_STATE, obsError: 'old' },
    { type: 'obs.state', payload: live }
  );
  assert.deepEqual(next.obs, live);
  assert.equal(next.obsError, null);
});

test('malformed OBS states are cleaned or refused', () => {
  assert.equal(parseObsState(null), null);
  assert.equal(parseObsState({ streaming: true }), null);
  assert.deepEqual(
    parseObsState({
      available: false,
      reason: 'made_up',
      streaming: 'yes',
      currentScene: 5,
      scenes: ['Game', 7, ''],
      inputs: [{ name: 'Mic', muted: 'no' }, { muted: true }, null]
    }),
    {
      available: false,
      streaming: false,
      recording: false,
      currentScene: '',
      scenes: ['Game'],
      inputs: [{ name: 'Mic', muted: false }]
    }
  );
  assert.equal(parseObsState({ available: false, reason: 'disabled' })?.reason, 'disabled');
});

test('OBS errors stay apart from the media and volume notice', () => {
  const next = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'error',
    payload: { code: 'obs_cooldown', message: 'Please wait a moment and try again' }
  });
  assert.equal(next.obsError, 'Please wait a moment and try again');
  assert.equal(next.error, null);
});
