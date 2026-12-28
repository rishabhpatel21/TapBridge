"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const controlsState_1 = require("../src/services/controlsState");
const mediaPlayers_1 = require("../src/services/mediaPlayers");
const player = (over) => ({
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
(0, node_test_1.default)('parsePlayers drops malformed, duplicate and non-array input', () => {
    strict_1.default.deepEqual((0, mediaPlayers_1.parsePlayers)('nope'), []);
    const parsed = (0, mediaPlayers_1.parsePlayers)([
        { id: 'a', app: 'Spotify', title: 'T', artist: 'A', state: 'playing' },
        { id: 'a', app: 'Dup' },
        { id: '', app: 'Empty' },
        null,
        { id: 'b', state: 'weird' }
    ]);
    strict_1.default.equal(parsed.length, 2);
    strict_1.default.equal(parsed[1].app, 'Player');
    strict_1.default.equal(parsed[1].state, 'unknown');
});
(0, node_test_1.default)('parsePlayers caps the number of players', () => {
    const many = Array.from({ length: 40 }, (_, index) => ({ id: `p${index}` }));
    strict_1.default.equal((0, mediaPlayers_1.parsePlayers)(many).length, 12);
});
(0, node_test_1.default)('the play button shows pause only while something plays', () => {
    strict_1.default.equal((0, mediaPlayers_1.playPauseIcon)(null), 'play');
    strict_1.default.equal((0, mediaPlayers_1.playPauseIcon)(player({ state: 'paused' })), 'play');
    strict_1.default.equal((0, mediaPlayers_1.playPauseIcon)(player({ state: 'playing' })), 'pause');
    strict_1.default.equal((0, mediaPlayers_1.nextCommandFor)(player({ state: 'playing' })), 'pause');
    strict_1.default.equal((0, mediaPlayers_1.nextCommandFor)(player({ state: 'stopped' })), 'play');
});
(0, node_test_1.default)('the main player is the one playing, else the first', () => {
    const first = player({ id: 'a' });
    const second = player({ id: 'b', state: 'playing' });
    strict_1.default.equal((0, mediaPlayers_1.currentPlayer)([first, second])?.id, 'b');
    strict_1.default.equal((0, mediaPlayers_1.currentPlayer)([first])?.id, 'a');
    strict_1.default.equal((0, mediaPlayers_1.currentPlayer)([]), null);
    strict_1.default.equal((0, mediaPlayers_1.currentPlayer)(null), null);
});
(0, node_test_1.default)('describeTrack joins whichever parts exist', () => {
    strict_1.default.equal((0, mediaPlayers_1.describeTrack)(player({})), 'Song · Band');
    strict_1.default.equal((0, mediaPlayers_1.describeTrack)(player({ artist: '' })), 'Song');
    strict_1.default.equal((0, mediaPlayers_1.describeTrack)(player({ title: '', artist: '' })), '');
});
(0, node_test_1.default)('media.players messages fill the controls state', () => {
    const next = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'media.players',
        payload: { players: [player({})] }
    });
    strict_1.default.equal(next.players?.length, 1);
});
(0, node_test_1.default)('parsePlayers keeps valid position, length and cover, and drops bad ones', () => {
    const [good, bad] = (0, mediaPlayers_1.parsePlayers)([
        { id: 'a', positionSec: 134, durationSec: 173, artwork: 'https://i.scdn.co/image/abc' },
        { id: 'b', positionSec: -1, durationSec: '99', artwork: 'file:///etc/passwd' }
    ]);
    strict_1.default.equal(good.positionSec, 134);
    strict_1.default.equal(good.durationSec, 173);
    strict_1.default.equal(good.artwork, 'https://i.scdn.co/image/abc');
    strict_1.default.equal(bad.positionSec, null);
    strict_1.default.equal(bad.durationSec, null);
    strict_1.default.equal(bad.artwork, '');
});
(0, node_test_1.default)('cleanArtwork accepts https and small images only', () => {
    strict_1.default.equal((0, mediaPlayers_1.cleanArtwork)('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
    for (const bad of [
        'http://a.com/x.png',
        'javascript:alert(1)',
        'data:image/svg+xml;base64,AAAA',
        7,
        null
    ]) {
        strict_1.default.equal((0, mediaPlayers_1.cleanArtwork)(bad), '');
    }
});
(0, node_test_1.default)('position advances only while playing and never passes the end', () => {
    strict_1.default.equal((0, mediaPlayers_1.interpolatePosition)(null, 100, true, 5000), null);
    strict_1.default.equal((0, mediaPlayers_1.interpolatePosition)(10, 100, true, 3000), 13);
    strict_1.default.equal((0, mediaPlayers_1.interpolatePosition)(10, 100, false, 3000), 10);
    strict_1.default.equal((0, mediaPlayers_1.interpolatePosition)(98, 100, true, 9000), 100);
    strict_1.default.equal((0, mediaPlayers_1.interpolatePosition)(10, null, true, 2000), 12);
});
(0, node_test_1.default)('clock text and progress ratio', () => {
    strict_1.default.equal((0, mediaPlayers_1.formatClock)(134), '2:14');
    strict_1.default.equal((0, mediaPlayers_1.formatClock)(5), '0:05');
    strict_1.default.equal((0, mediaPlayers_1.formatClock)(3790), '1:03:10');
    strict_1.default.equal((0, mediaPlayers_1.formatClock)(-4), '0:00');
    strict_1.default.equal((0, mediaPlayers_1.progressRatio)(50, 200), 0.25);
    strict_1.default.equal((0, mediaPlayers_1.progressRatio)(250, 200), 1);
    strict_1.default.equal((0, mediaPlayers_1.progressRatio)(null, 200), null);
    strict_1.default.equal((0, mediaPlayers_1.progressRatio)(10, 0), null);
});
(0, node_test_1.default)('the All chip pauses everything playing, or resumes the current player', () => {
    const playing = player({ id: 'a', state: 'playing' });
    const alsoPlaying = player({ id: 'b', state: 'playing' });
    const paused = player({ id: 'c', state: 'paused' });
    strict_1.default.deepEqual((0, mediaPlayers_1.allPlayersCommands)([playing, paused, alsoPlaying]), [
        { id: 'a', command: 'pause' },
        { id: 'b', command: 'pause' }
    ]);
    strict_1.default.deepEqual((0, mediaPlayers_1.allPlayersCommands)([paused]), [{ id: 'c', command: 'play' }]);
    strict_1.default.deepEqual((0, mediaPlayers_1.allPlayersCommands)([]), []);
});
(0, node_test_1.default)('an optimistic play/pause flips only the tapped players and leaves the input alone', () => {
    const a = player({ id: 'a', state: 'playing' });
    const b = player({ id: 'b', state: 'paused' });
    const list = [a, b];
    const next = (0, mediaPlayers_1.withTogglePlayPause)(list, ['a']);
    strict_1.default.equal(next[0].state, 'paused');
    strict_1.default.equal(next[1].state, 'paused');
    strict_1.default.equal(list[0].state, 'playing');
    strict_1.default.equal((0, mediaPlayers_1.withTogglePlayPause)(list, ['b'])[1].state, 'playing');
    strict_1.default.deepEqual((0, mediaPlayers_1.withTogglePlayPause)(list, ['zzz']), list);
});
(0, node_test_1.default)('a tap on the progress bar maps to whole seconds and stays inside the track', () => {
    strict_1.default.equal((0, mediaPlayers_1.seekTargetSeconds)(0, 200, 300), 0);
    strict_1.default.equal((0, mediaPlayers_1.seekTargetSeconds)(100, 200, 300), 150);
    strict_1.default.equal((0, mediaPlayers_1.seekTargetSeconds)(200, 200, 300), 300);
    strict_1.default.equal((0, mediaPlayers_1.seekTargetSeconds)(-30, 200, 300), 0);
    strict_1.default.equal((0, mediaPlayers_1.seekTargetSeconds)(999, 200, 300), 300);
    strict_1.default.equal((0, mediaPlayers_1.seekTargetSeconds)(67, 200, 301), 101);
});
(0, node_test_1.default)('no seek target without a bar width, a length, or a real tap', () => {
    strict_1.default.equal((0, mediaPlayers_1.seekTargetSeconds)(10, 0, 300), null);
    strict_1.default.equal((0, mediaPlayers_1.seekTargetSeconds)(10, 200, null), null);
    strict_1.default.equal((0, mediaPlayers_1.seekTargetSeconds)(10, 200, 0), null);
    strict_1.default.equal((0, mediaPlayers_1.seekTargetSeconds)(NaN, 200, 300), null);
});
const COVER = 'data:image/png;base64,AAAA';
const COVER_ID = '0123456789abcdef';
(0, node_test_1.default)('parsePlayers keeps a well-formed cover id and drops a malformed one', () => {
    const [good, bad, none] = (0, mediaPlayers_1.parsePlayers)([
        { id: 'a', artworkId: COVER_ID },
        { id: 'b', artworkId: 'not-an-id' },
        { id: 'c' }
    ]);
    strict_1.default.equal(good.artworkId, COVER_ID);
    strict_1.default.equal('artworkId' in bad, false);
    strict_1.default.equal('artworkId' in none, false);
});
(0, node_test_1.default)('resolveArtwork stores a shipped cover and reuses it when the PC leaves it out', () => {
    const first = (0, mediaPlayers_1.resolveArtwork)([player({ artwork: COVER, artworkId: COVER_ID })], {});
    strict_1.default.equal(first.players[0].artwork, COVER);
    strict_1.default.equal('artworkId' in first.players[0], false);
    const second = (0, mediaPlayers_1.resolveArtwork)([player({ artwork: '', artworkId: COVER_ID })], first.cache);
    strict_1.default.equal(second.players[0].artwork, COVER);
    strict_1.default.deepEqual(second.cache, first.cache);
});
(0, node_test_1.default)('resolveArtwork does not reuse a cover held under a different id', () => {
    const held = (0, mediaPlayers_1.resolveArtwork)([player({ artwork: COVER, artworkId: COVER_ID })], {}).cache;
    const other = (0, mediaPlayers_1.resolveArtwork)([player({ artwork: '', artworkId: 'fedcba9876543210' })], held);
    strict_1.default.equal(other.players[0].artwork, '');
    strict_1.default.deepEqual(other.cache, {});
});
(0, node_test_1.default)('resolveArtwork forgets covers of players that left or lost their cover', () => {
    const held = (0, mediaPlayers_1.resolveArtwork)([player({ id: 'a', artwork: COVER, artworkId: COVER_ID })], {}).cache;
    strict_1.default.deepEqual((0, mediaPlayers_1.resolveArtwork)([], held).cache, {});
    strict_1.default.deepEqual((0, mediaPlayers_1.resolveArtwork)([player({ id: 'a', artwork: '' })], held).cache, {});
});
(0, node_test_1.default)('resolveArtwork leaves a plain polled list, with full covers and no ids, as it is', () => {
    const polled = (0, mediaPlayers_1.resolveArtwork)([player({ artwork: COVER })], {});
    strict_1.default.equal(polled.players[0].artwork, COVER);
    strict_1.default.deepEqual(polled.cache, {});
});
(0, node_test_1.default)('a pushed media.players list fills the cover from the last one and marks the PC as pushing', () => {
    const full = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'media.players',
        payload: {
            push: true,
            players: [player({ state: 'playing', artwork: COVER, artworkId: COVER_ID })]
        }
    });
    strict_1.default.equal(full.mediaPush, true);
    const light = (0, controlsState_1.reduceControlsMessage)(full, {
        type: 'media.players',
        payload: {
            push: true,
            players: [player({ state: 'paused', artwork: '', artworkId: COVER_ID })]
        }
    });
    strict_1.default.equal(light.players?.[0].state, 'paused');
    strict_1.default.equal(light.players?.[0].artwork, COVER);
});
(0, node_test_1.default)('an older PC that sends no push flag leaves the phone polling', () => {
    const state = (0, controlsState_1.reduceControlsMessage)(controlsState_1.INITIAL_CONTROLS_STATE, {
        type: 'media.players',
        payload: { players: [player({ artwork: COVER })] }
    });
    strict_1.default.equal(state.mediaPush, false);
    strict_1.default.equal(state.players?.[0].artwork, COVER);
});
(0, node_test_1.default)('parsePlayers keeps an album when the PC sends one and omits it otherwise', () => {
    const [withAlbum, without] = (0, mediaPlayers_1.parsePlayers)([
        { id: 'a', album: 'The Album' },
        { id: 'b', album: 5 }
    ]);
    strict_1.default.equal(withAlbum.album, 'The Album');
    strict_1.default.equal('album' in without, false);
});
