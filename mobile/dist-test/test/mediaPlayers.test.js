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
