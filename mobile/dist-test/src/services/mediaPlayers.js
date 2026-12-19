"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.describeTrack = exports.nextCommandFor = exports.playPauseIcon = exports.currentPlayer = exports.parsePlayers = void 0;
const STATES = ['playing', 'paused', 'stopped', 'unknown'];
const MAX_TEXT_LENGTH = 120;
const MAX_PLAYERS = 12;
const text = (value) => typeof value === 'string' ? value.slice(0, MAX_TEXT_LENGTH) : '';
/** Keeps only well-formed players from a PC message so a bad one cannot break the screen. */
const parsePlayers = (value) => {
    if (!Array.isArray(value))
        return [];
    const seen = new Set();
    const players = [];
    for (const entry of value) {
        if (typeof entry !== 'object' || entry === null)
            continue;
        const row = entry;
        if (typeof row.id !== 'string' || row.id.length === 0 || seen.has(row.id))
            continue;
        seen.add(row.id);
        players.push({
            id: row.id,
            app: text(row.app) || 'Player',
            title: text(row.title),
            artist: text(row.artist),
            state: STATES.includes(row.state)
                ? row.state
                : 'unknown'
        });
        if (players.length >= MAX_PLAYERS)
            break;
    }
    return players;
};
exports.parsePlayers = parsePlayers;
/** The player the main button controls: the one playing, else the first. */
const currentPlayer = (players) => players?.find((player) => player.state === 'playing') ?? players?.[0] ?? null;
exports.currentPlayer = currentPlayer;
/**
 * Which icon the play/pause button shows. While something plays it offers pause; otherwise play.
 * With no known player it shows play, so the two glyphs are never drawn together.
 */
const playPauseIcon = (player) => player?.state === 'playing' ? 'pause' : 'play';
exports.playPauseIcon = playPauseIcon;
const nextCommandFor = (player) => player.state === 'playing' ? 'pause' : 'play';
exports.nextCommandFor = nextCommandFor;
/** One line under the app name: "Title - Artist", whichever parts exist. */
const describeTrack = (player) => [player.title, player.artist].filter((part) => part.length > 0).join(' · ');
exports.describeTrack = describeTrack;
