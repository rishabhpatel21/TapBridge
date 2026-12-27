import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_CONTROLS_STATE, reduceControlsMessage } from '../src/services/controlsState';
import {
  allPlayersCommands,
  resolveArtwork,
  withTogglePlayPause,
  cleanArtwork,
  currentPlayer,
  formatClock,
  interpolatePosition,
  progressRatio,
  describeTrack,
  nextCommandFor,
  parsePlayers,
  playPauseIcon,
  seekTargetSeconds
} from '../src/services/mediaPlayers';
import type { MediaPlayer } from '../src/types/ws';

const player = (over: Partial<MediaPlayer>): MediaPlayer => ({
  id: 'a',
  app: 'Spotify',
  title: 'Song',
  artist: 'Band',
  state: 'paused',
  positionSec: null,
  durationSec: null,
  artwork: '',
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

test('parsePlayers keeps valid position, length and cover, and drops bad ones', () => {
  const [good, bad] = parsePlayers([
    { id: 'a', positionSec: 134, durationSec: 173, artwork: 'https://i.scdn.co/image/abc' },
    { id: 'b', positionSec: -1, durationSec: '99', artwork: 'file:///etc/passwd' }
  ]);
  assert.equal(good.positionSec, 134);
  assert.equal(good.durationSec, 173);
  assert.equal(good.artwork, 'https://i.scdn.co/image/abc');
  assert.equal(bad.positionSec, null);
  assert.equal(bad.durationSec, null);
  assert.equal(bad.artwork, '');
});

test('cleanArtwork accepts https and small images only', () => {
  assert.equal(
    cleanArtwork('data:image/png;base64,iVBORw0KGgo='),
    'data:image/png;base64,iVBORw0KGgo='
  );
  for (const bad of [
    'http://a.com/x.png',
    'javascript:alert(1)',
    'data:image/svg+xml;base64,AAAA',
    7,
    null
  ]) {
    assert.equal(cleanArtwork(bad), '');
  }
});

test('position advances only while playing and never passes the end', () => {
  assert.equal(interpolatePosition(null, 100, true, 5000), null);
  assert.equal(interpolatePosition(10, 100, true, 3000), 13);
  assert.equal(interpolatePosition(10, 100, false, 3000), 10);
  assert.equal(interpolatePosition(98, 100, true, 9000), 100);
  assert.equal(interpolatePosition(10, null, true, 2000), 12);
});

test('clock text and progress ratio', () => {
  assert.equal(formatClock(134), '2:14');
  assert.equal(formatClock(5), '0:05');
  assert.equal(formatClock(3790), '1:03:10');
  assert.equal(formatClock(-4), '0:00');
  assert.equal(progressRatio(50, 200), 0.25);
  assert.equal(progressRatio(250, 200), 1);
  assert.equal(progressRatio(null, 200), null);
  assert.equal(progressRatio(10, 0), null);
});

test('the All chip pauses everything playing, or resumes the current player', () => {
  const playing = player({ id: 'a', state: 'playing' });
  const alsoPlaying = player({ id: 'b', state: 'playing' });
  const paused = player({ id: 'c', state: 'paused' });
  assert.deepEqual(allPlayersCommands([playing, paused, alsoPlaying]), [
    { id: 'a', command: 'pause' },
    { id: 'b', command: 'pause' }
  ]);
  assert.deepEqual(allPlayersCommands([paused]), [{ id: 'c', command: 'play' }]);
  assert.deepEqual(allPlayersCommands([]), []);
});

test('an optimistic play/pause flips only the tapped players and leaves the input alone', () => {
  const a = player({ id: 'a', state: 'playing' });
  const b = player({ id: 'b', state: 'paused' });
  const list = [a, b];
  const next = withTogglePlayPause(list, ['a']);
  assert.equal(next[0].state, 'paused');
  assert.equal(next[1].state, 'paused');
  assert.equal(list[0].state, 'playing');
  assert.equal(withTogglePlayPause(list, ['b'])[1].state, 'playing');
  assert.deepEqual(withTogglePlayPause(list, ['zzz']), list);
});

test('a tap on the progress bar maps to whole seconds and stays inside the track', () => {
  assert.equal(seekTargetSeconds(0, 200, 300), 0);
  assert.equal(seekTargetSeconds(100, 200, 300), 150);
  assert.equal(seekTargetSeconds(200, 200, 300), 300);
  assert.equal(seekTargetSeconds(-30, 200, 300), 0);
  assert.equal(seekTargetSeconds(999, 200, 300), 300);
  assert.equal(seekTargetSeconds(67, 200, 301), 101);
});

test('no seek target without a bar width, a length, or a real tap', () => {
  assert.equal(seekTargetSeconds(10, 0, 300), null);
  assert.equal(seekTargetSeconds(10, 200, null), null);
  assert.equal(seekTargetSeconds(10, 200, 0), null);
  assert.equal(seekTargetSeconds(NaN, 200, 300), null);
});

const COVER = 'data:image/png;base64,AAAA';
const COVER_ID = '0123456789abcdef';

test('parsePlayers keeps a well-formed cover id and drops a malformed one', () => {
  const [good, bad, none] = parsePlayers([
    { id: 'a', artworkId: COVER_ID },
    { id: 'b', artworkId: 'not-an-id' },
    { id: 'c' }
  ]);
  assert.equal(good.artworkId, COVER_ID);
  assert.equal('artworkId' in bad, false);
  assert.equal('artworkId' in none, false);
});

test('resolveArtwork stores a shipped cover and reuses it when the PC leaves it out', () => {
  const first = resolveArtwork([player({ artwork: COVER, artworkId: COVER_ID })], {});
  assert.equal(first.players[0].artwork, COVER);
  assert.equal('artworkId' in first.players[0], false);
  const second = resolveArtwork([player({ artwork: '', artworkId: COVER_ID })], first.cache);
  assert.equal(second.players[0].artwork, COVER);
  assert.deepEqual(second.cache, first.cache);
});

test('resolveArtwork does not reuse a cover held under a different id', () => {
  const held = resolveArtwork([player({ artwork: COVER, artworkId: COVER_ID })], {}).cache;
  const other = resolveArtwork([player({ artwork: '', artworkId: 'fedcba9876543210' })], held);
  assert.equal(other.players[0].artwork, '');
  assert.deepEqual(other.cache, {});
});

test('resolveArtwork forgets covers of players that left or lost their cover', () => {
  const held = resolveArtwork(
    [player({ id: 'a', artwork: COVER, artworkId: COVER_ID })],
    {}
  ).cache;
  assert.deepEqual(resolveArtwork([], held).cache, {});
  assert.deepEqual(resolveArtwork([player({ id: 'a', artwork: '' })], held).cache, {});
});

test('resolveArtwork leaves a plain polled list, with full covers and no ids, as it is', () => {
  const polled = resolveArtwork([player({ artwork: COVER })], {});
  assert.equal(polled.players[0].artwork, COVER);
  assert.deepEqual(polled.cache, {});
});

test('a pushed media.players list fills the cover from the last one and marks the PC as pushing', () => {
  const full = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'media.players',
    payload: {
      push: true,
      players: [player({ state: 'playing', artwork: COVER, artworkId: COVER_ID })]
    }
  });
  assert.equal(full.mediaPush, true);
  const light = reduceControlsMessage(full, {
    type: 'media.players',
    payload: {
      push: true,
      players: [player({ state: 'paused', artwork: '', artworkId: COVER_ID })]
    }
  });
  assert.equal(light.players?.[0].state, 'paused');
  assert.equal(light.players?.[0].artwork, COVER);
});

test('an older PC that sends no push flag leaves the phone polling', () => {
  const state = reduceControlsMessage(INITIAL_CONTROLS_STATE, {
    type: 'media.players',
    payload: { players: [player({ artwork: COVER })] }
  });
  assert.equal(state.mediaPush, false);
  assert.equal(state.players?.[0].artwork, COVER);
});

test('parsePlayers keeps an album when the PC sends one and omits it otherwise', () => {
  const [withAlbum, without] = parsePlayers([
    { id: 'a', album: 'The Album' },
    { id: 'b', album: 5 }
  ]);
  assert.equal(withAlbum.album, 'The Album');
  assert.equal('album' in without, false);
});
