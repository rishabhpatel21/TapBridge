"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const lrc_1 = require("../src/services/lrc");
(0, node_test_1.default)('parseLrc reads minutes, seconds and fractions', () => {
    const lines = (0, lrc_1.parseLrc)('[00:12.50] first\n[01:05.5] second\n[1:02] third\n[00:00:25] fourth');
    strict_1.default.deepEqual(lines, [
        { timeSec: 0.25, text: 'fourth' },
        { timeSec: 12.5, text: 'first' },
        { timeSec: 62, text: 'third' },
        { timeSec: 65.5, text: 'second' }
    ]);
});
(0, node_test_1.default)('parseLrc treats three fraction digits as milliseconds', () => {
    strict_1.default.equal((0, lrc_1.parseLrc)('[00:01.250] a')[0].timeSec, 1.25);
    strict_1.default.equal((0, lrc_1.parseLrc)('[00:01.05] a')[0].timeSec, 1.05);
});
(0, node_test_1.default)('parseLrc gives a line with several times once for each, in order', () => {
    const lines = (0, lrc_1.parseLrc)('[00:10.00][00:30.00] chorus\n[00:20.00] verse');
    strict_1.default.deepEqual(lines.map((line) => [line.timeSec, line.text]), [
        [10, 'chorus'],
        [20, 'verse'],
        [30, 'chorus']
    ]);
});
(0, node_test_1.default)('parseLrc ignores metadata, untimed lines and blank input', () => {
    const lines = (0, lrc_1.parseLrc)('[ar:Someone]\n[ti:A song]\n[al:Album]\nno time here\n\n[00:05.00] real');
    strict_1.default.deepEqual(lines, [{ timeSec: 5, text: 'real' }]);
    strict_1.default.deepEqual((0, lrc_1.parseLrc)(''), []);
    strict_1.default.deepEqual((0, lrc_1.parseLrc)('just words'), []);
});
(0, node_test_1.default)('parseLrc keeps empty lines as gaps and strips word timings', () => {
    const lines = (0, lrc_1.parseLrc)('[00:05.00]\n[00:06.00] <00:06.00>Hello <00:06.50>there');
    strict_1.default.deepEqual(lines, [
        { timeSec: 5, text: '' },
        { timeSec: 6, text: 'Hello there' }
    ]);
});
(0, node_test_1.default)('parseLrc applies an offset tag in milliseconds, never below zero', () => {
    const lines = (0, lrc_1.parseLrc)('[offset:+500]\n[00:01.00] a\n[00:10.00] b');
    strict_1.default.deepEqual(lines.map((line) => line.timeSec), [0.5, 9.5]);
    strict_1.default.equal((0, lrc_1.parseLrc)('[offset:5000]\n[00:01.00] a')[0].timeSec, 0);
    strict_1.default.equal((0, lrc_1.parseLrc)('[offset:-1000]\n[00:01.00] a')[0].timeSec, 2);
});
(0, node_test_1.default)('parseLrc handles Windows line endings and keeps equal times in their order', () => {
    const lines = (0, lrc_1.parseLrc)('[00:01.00] a\r\n[00:01.00] b\r\n[00:00.50] c');
    strict_1.default.deepEqual(lines.map((line) => line.text), ['c', 'a', 'b']);
});
(0, node_test_1.default)('parseLrc is bounded: oversized input, too many lines, long lines, odd types', () => {
    strict_1.default.deepEqual((0, lrc_1.parseLrc)('x'.repeat(lrc_1.MAX_LRC_CHARS + 1)), []);
    const many = Array.from({ length: lrc_1.MAX_LYRIC_LINES + 50 }, (_, i) => `[00:${String(i % 60).padStart(2, '0')}.00] l`);
    strict_1.default.equal((0, lrc_1.parseLrc)(many.join('\n')).length, lrc_1.MAX_LYRIC_LINES);
    strict_1.default.equal((0, lrc_1.parseLrc)(`[00:01.00] ${'w'.repeat(1000)}`)[0].text.length, lrc_1.MAX_LYRIC_LINE_LENGTH);
    for (const odd of [null, undefined, 42, {}, ['[00:01.00] a']])
        strict_1.default.deepEqual((0, lrc_1.parseLrc)(odd), []);
});
(0, node_test_1.default)('parseLrc does not trust a malformed tag', () => {
    strict_1.default.deepEqual((0, lrc_1.parseLrc)('[00:7.00] short seconds\n[aa:bb] words'), []);
});
const LINES = (0, lrc_1.parseLrc)('[00:10.00] one\n[00:20.00] two\n[00:30.00] three');
(0, node_test_1.default)('currentLineIndex finds the line being sung', () => {
    strict_1.default.equal((0, lrc_1.currentLineIndex)(LINES, 0), -1);
    strict_1.default.equal((0, lrc_1.currentLineIndex)(LINES, 9.99), -1);
    strict_1.default.equal((0, lrc_1.currentLineIndex)(LINES, 10), 0);
    strict_1.default.equal((0, lrc_1.currentLineIndex)(LINES, 25), 1);
    strict_1.default.equal((0, lrc_1.currentLineIndex)(LINES, 30), 2);
    strict_1.default.equal((0, lrc_1.currentLineIndex)(LINES, 9999), 2);
});
(0, node_test_1.default)('currentLineIndex gives -1 without a position or lines', () => {
    strict_1.default.equal((0, lrc_1.currentLineIndex)(LINES, null), -1);
    strict_1.default.equal((0, lrc_1.currentLineIndex)(LINES, Number.NaN), -1);
    strict_1.default.equal((0, lrc_1.currentLineIndex)([], 5), -1);
});
(0, node_test_1.default)('lyricsWindow shows one line before and two after, skipping gaps', () => {
    const lines = (0, lrc_1.parseLrc)('[00:01.00] a\n[00:02.00] b\n[00:03.00]\n[00:04.00] c\n[00:05.00] d');
    const rows = (0, lrc_1.lyricsWindow)(lines, 1);
    strict_1.default.deepEqual(rows.map((row) => [row.text, row.role]), [
        ['a', 'past'],
        ['b', 'current'],
        ['c', 'next'],
        ['d', 'next']
    ]);
});
(0, node_test_1.default)('lyricsWindow shows a note under the cursor in a gap, and the first lines before the start', () => {
    const lines = (0, lrc_1.parseLrc)('[00:01.00] a\n[00:02.00]\n[00:03.00] b');
    strict_1.default.deepEqual((0, lrc_1.lyricsWindow)(lines, 1).map((row) => row.text), ['a', '♪', 'b']);
    strict_1.default.deepEqual((0, lrc_1.lyricsWindow)(lines, -1).map((row) => [row.text, row.role]), [
        ['a', 'next'],
        ['b', 'next']
    ]);
    strict_1.default.deepEqual((0, lrc_1.lyricsWindow)([], 0), []);
});
