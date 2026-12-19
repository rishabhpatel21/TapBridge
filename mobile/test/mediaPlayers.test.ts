import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_CONTROLS_STATE, reduceControlsMessage } from '../src/services/controlsState';
import {
  currentPlayer,
  describeTrack,
  nextCommandFor,
  parsePlayers,
  playPauseIcon
} from '../src/services/mediaPlayers';
import type { MediaPlayer } from '../src/types/ws';

const player = (over: Partial<MediaPlayer>): MediaPlayer => ({
  id: 'a',
  app: 'Spotify',
  title: 'Song',
  artist: 'Band',
  state: 'paused',
  ...over
});

test('parsePlayers drops malformed, duplicate and non-array input', () => {
  assert.deepEqual(parsePlayers('nope'), []);
  const parsed = parsePlayers([
    { id: 'a', app: 'Spotify', title: 'T', artist: 'A', state: 'playing' },
    { id: 'a', app: 'Dup' },
    { id: '', app: 'Empty' },
    null,
    { id: 'b', state: 'weird' }
  ]);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[1].app, 'Player');
  assert.equal(parsed[1].state, 'unknown');
});

test('parsePlayers caps the number of players', () => {
  const many = Array.from({ length: 40 }, (_, index) => ({ id: `p${index}` }));
  assert.equal(parsePlayers(many).length, 12);
});

test('the play button shows pause only while something plays', () => {
  assert.equal(playPauseIcon(null), 'play');
  assert.equal(playPauseIcon(player({ state: 'paused' })), 'play');
  assert.equal(playPauseIcon(player({ state: 'playing' })), 'pause');
  assert.equal(nextCommandFor(player({ state: 'playing' })), 'pause');
  assert.equal(nextCommandFor(player({ state: 'stopped' })), 'play');
});

test('the main player is the one playing, else the first', () => {
  const first = player({ id: 'a' });
  const second = player({ id: 'b', state: 'playing' });
  assert.equal(currentPlayer([first, second])?.id, 'b');
  assert.equal(currentPlayer([first])?.id, 'a');
  assert.equal(currentPlayer([]), null);
  assert.equal(currentPlayer(null), null);
});

test('describeTrack joins whichever parts exist', () => {
  assert.equal(describeTrack(player({})), 'Song · Band');
  assert.equal(describeTrack(player({ artist: '' })), 'Song');
  assert.equal(describeTrack(player({ title: '', artist: '' })), '');
});

test('media.players messages fill the controls state', () => {
  const next = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'media.players',
    payload: { players: [player({})] }
  });
  assert.equal(next.players?.length, 1);
});
