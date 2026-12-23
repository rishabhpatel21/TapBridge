import assert from 'node:assert/strict';
import test from 'node:test';
import {
  INITIAL_CONTROLS_STATE,
  dropObsState,
  reduceControlsMessage
} from '../src/services/controlsState';
import {
  ObsState,
  errorEndsAppsLoading,
  hasMixer,
  isObsErrorCode,
  parseObsState
} from '../src/services/obsState';

const live: ObsState = {
  available: true,
  streaming: true,
  recording: false,
  currentScene: 'Game',
  scenes: ['Game', 'Break'],
  inputs: [{ name: 'Mic', muted: true }],
  streamMs: 61_000,
  recordMs: null,
  recordPaused: false,
  virtualCam: true,
  replayBuffer: false,
  micInput: 'Mic'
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
      inputs: [{ name: 'Mic', muted: false }],
      streamMs: null,
      recordMs: null,
      recordPaused: false,
      virtualCam: null,
      replayBuffer: null,
      micInput: null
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

test('a confirmed OBS action is stored as the last action and clears the OBS error', () => {
  assert.equal(INITIAL_CONTROLS_STATE.obsLastAction, null);
  const next = reduceControlsMessage(
    { ...INITIAL_CONTROLS_STATE, obsError: 'old' },
    { type: 'obs.result', payload: { action: 'replay.save', ok: true } }
  );
  assert.deepEqual(next.obsLastAction, { action: 'replay.save', ok: true });
  assert.equal(next.obsError, null);
});

test('OBS errors are told apart from errors that belong to the app list', () => {
  assert.equal(isObsErrorCode('obs_unknown_target'), true);
  assert.equal(isObsErrorCode('obs_failed'), true);
  assert.equal(isObsErrorCode('launch_failed'), false);
  assert.equal(isObsErrorCode(undefined), false);
  assert.equal(errorEndsAppsLoading('obs_not_running'), false);
  assert.equal(errorEndsAppsLoading('launch_failed'), true);
  assert.equal(errorEndsAppsLoading(undefined), true);
});

test('a missing or malformed new field is read as null, never guessed', () => {
  const base = { available: true, streaming: true, recording: true };
  const parsed = parseObsState({
    ...base,
    streamMs: -1,
    recordMs: 'soon',
    recordPaused: 'yes',
    virtualCam: 1,
    replayBuffer: 'on',
    micInput: ''
  });
  assert.equal(parsed?.streamMs, null);
  assert.equal(parsed?.recordMs, null);
  assert.equal(parsed?.recordPaused, false);
  assert.equal(parsed?.virtualCam, null);
  assert.equal(parsed?.replayBuffer, null);
  assert.equal(parsed?.micInput, null);

  const old = parseObsState(base);
  assert.equal(old?.streamMs, null);
  assert.equal(old?.virtualCam, null);
  assert.equal(old?.micInput, null);
  assert.equal(parseObsState({ ...base, streamMs: Number.NaN })?.streamMs, null);
  assert.equal(parseObsState({ ...base, streamMs: Infinity })?.streamMs, null);
});

test('valid new fields are kept', () => {
  const parsed = parseObsState({
    available: true,
    streamMs: 1500.7,
    recordMs: 0,
    recordPaused: true,
    virtualCam: false,
    replayBuffer: true,
    micInput: 'Mic'
  });
  assert.equal(parsed?.streamMs, 1500);
  assert.equal(parsed?.recordMs, 0);
  assert.equal(parsed?.recordPaused, true);
  assert.equal(parsed?.virtualCam, false);
  assert.equal(parsed?.replayBuffer, true);
  assert.equal(parsed?.micInput, 'Mic');
});

test('each OBS error keeps its code, as a new value every time', () => {
  const error = (code: string) => ({ type: 'error', payload: { code, message: 'Nope' } }) as const;
  const first = reduceControlsMessage(INITIAL_CONTROLS_STATE, error('obs_unconfirmed'));
  assert.deepEqual(first.obsErrorInfo, { code: 'obs_unconfirmed', message: 'Nope' });
  const second = reduceControlsMessage(first, error('obs_unconfirmed'));
  assert.notEqual(second.obsErrorInfo, first.obsErrorInfo);
  const cleared = reduceControlsMessage(second, { type: 'obs.state', payload: live });
  assert.equal(cleared.obsErrorInfo, null);
});

test('leaving the connection drops everything known about OBS and nothing else', () => {
  const connected = {
    ...INITIAL_CONTROLS_STATE,
    enabled: [],
    obs: live,
    obsError: 'x',
    obsErrorInfo: { code: 'obs_failed', message: 'x' },
    obsLastAction: { action: 'replay.save' as const, ok: true as const }
  };
  const dropped = dropObsState(connected);
  assert.equal(dropped.obs, null);
  assert.equal(dropped.obsError, null);
  assert.equal(dropped.obsErrorInfo, null);
  assert.equal(dropped.obsLastAction, null);
  assert.deepEqual(dropped.enabled, []);
  assert.equal(dropObsState(INITIAL_CONTROLS_STATE), INITIAL_CONTROLS_STATE);
});

test('a PC that reports volumes is told apart from one that does not, and from one that could not read', () => {
  const withDb = parseObsState({
    ...live,
    inputs: [
      { name: 'Mic', muted: false, volumeDb: -4.5 },
      { name: 'Desktop', muted: true, volumeDb: null },
      { name: 'Loud', muted: false, volumeDb: 3.2 },
      { name: 'Odd', muted: false, volumeDb: 'loud' },
      { name: 'Inf', muted: false, volumeDb: -Infinity }
    ]
  });
  assert.deepEqual(
    withDb?.inputs.map((input) => input.volumeDb),
    [-4.5, null, 3.2, null, null]
  );
  assert.equal(withDb ? hasMixer(withDb) : false, true);
  const older = parseObsState({ ...live, inputs: [{ name: 'Mic', muted: true }] });
  assert.equal(older?.inputs[0].volumeDb, undefined);
  assert.equal('volumeDb' in (older?.inputs[0] ?? {}), false);
  assert.equal(older ? hasMixer(older) : true, false);
  const unreadable = parseObsState({
    ...live,
    inputs: [{ name: 'Mic', muted: true, volumeDb: null }]
  });
  assert.equal(unreadable?.inputs[0].volumeDb, null);
  assert.equal(unreadable ? hasMixer(unreadable) : false, true);
  const none = parseObsState({ ...live, inputs: [] });
  assert.equal(none ? hasMixer(none) : true, false);
});
