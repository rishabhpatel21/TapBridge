import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_LRC_CHARS,
  MAX_LYRIC_LINES,
  MAX_LYRIC_LINE_LENGTH,
  currentLineIndex,
  lyricsWindow,
  parseLrc
} from '../src/services/lrc';

test('parseLrc reads minutes, seconds and fractions', () => {
  const lines = parseLrc('[00:12.50] first\n[01:05.5] second\n[1:02] third\n[00:00:25] fourth');
  assert.deepEqual(lines, [
    { timeSec: 0.25, text: 'fourth' },
    { timeSec: 12.5, text: 'first' },
    { timeSec: 62, text: 'third' },
    { timeSec: 65.5, text: 'second' }
  ]);
});

test('parseLrc treats three fraction digits as milliseconds', () => {
  assert.equal(parseLrc('[00:01.250] a')[0].timeSec, 1.25);
  assert.equal(parseLrc('[00:01.05] a')[0].timeSec, 1.05);
});

test('parseLrc gives a line with several times once for each, in order', () => {
  const lines = parseLrc('[00:10.00][00:30.00] chorus\n[00:20.00] verse');
  assert.deepEqual(
    lines.map((line) => [line.timeSec, line.text]),
    [
      [10, 'chorus'],
      [20, 'verse'],
      [30, 'chorus']
    ]
  );
});

test('parseLrc ignores metadata, untimed lines and blank input', () => {
  const lines = parseLrc('[ar:Someone]\n[ti:A song]\n[al:Album]\nno time here\n\n[00:05.00] real');
  assert.deepEqual(lines, [{ timeSec: 5, text: 'real' }]);
  assert.deepEqual(parseLrc(''), []);
  assert.deepEqual(parseLrc('just words'), []);
});

test('parseLrc keeps empty lines as gaps and strips word timings', () => {
  const lines = parseLrc('[00:05.00]\n[00:06.00] <00:06.00>Hello <00:06.50>there');
  assert.deepEqual(lines, [
    { timeSec: 5, text: '' },
    { timeSec: 6, text: 'Hello there' }
  ]);
});

test('parseLrc applies an offset tag in milliseconds, never below zero', () => {
  const lines = parseLrc('[offset:+500]\n[00:01.00] a\n[00:10.00] b');
  assert.deepEqual(
    lines.map((line) => line.timeSec),
    [0.5, 9.5]
  );
  assert.equal(parseLrc('[offset:5000]\n[00:01.00] a')[0].timeSec, 0);
  assert.equal(parseLrc('[offset:-1000]\n[00:01.00] a')[0].timeSec, 2);
});

test('parseLrc handles Windows line endings and keeps equal times in their order', () => {
  const lines = parseLrc('[00:01.00] a\r\n[00:01.00] b\r\n[00:00.50] c');
  assert.deepEqual(
    lines.map((line) => line.text),
    ['c', 'a', 'b']
  );
});

test('parseLrc is bounded: oversized input, too many lines, long lines, odd types', () => {
  assert.deepEqual(parseLrc('x'.repeat(MAX_LRC_CHARS + 1)), []);
  const many = Array.from(
    { length: MAX_LYRIC_LINES + 50 },
    (_, i) => `[00:${String(i % 60).padStart(2, '0')}.00] l`
  );
  assert.equal(parseLrc(many.join('\n')).length, MAX_LYRIC_LINES);
  assert.equal(parseLrc(`[00:01.00] ${'w'.repeat(1000)}`)[0].text.length, MAX_LYRIC_LINE_LENGTH);
  for (const odd of [null, undefined, 42, {}, ['[00:01.00] a']])
    assert.deepEqual(parseLrc(odd), []);
});

test('parseLrc does not trust a malformed tag', () => {
  assert.deepEqual(parseLrc('[00:7.00] short seconds\n[aa:bb] words'), []);
});

const LINES = parseLrc('[00:10.00] one\n[00:20.00] two\n[00:30.00] three');

test('currentLineIndex finds the line being sung', () => {
  assert.equal(currentLineIndex(LINES, 0), -1);
  assert.equal(currentLineIndex(LINES, 9.99), -1);
  assert.equal(currentLineIndex(LINES, 10), 0);
  assert.equal(currentLineIndex(LINES, 25), 1);
  assert.equal(currentLineIndex(LINES, 30), 2);
  assert.equal(currentLineIndex(LINES, 9999), 2);
});

test('currentLineIndex gives -1 without a position or lines', () => {
  assert.equal(currentLineIndex(LINES, null), -1);
  assert.equal(currentLineIndex(LINES, Number.NaN), -1);
  assert.equal(currentLineIndex([], 5), -1);
});

test('lyricsWindow shows one line before and two after, skipping gaps', () => {
  const lines = parseLrc('[00:01.00] a\n[00:02.00] b\n[00:03.00]\n[00:04.00] c\n[00:05.00] d');
  const rows = lyricsWindow(lines, 1);
  assert.deepEqual(
    rows.map((row) => [row.text, row.role]),
    [
      ['a', 'past'],
      ['b', 'current'],
      ['c', 'next'],
      ['d', 'next']
    ]
  );
});

test('lyricsWindow shows a note under the cursor in a gap, and the first lines before the start', () => {
  const lines = parseLrc('[00:01.00] a\n[00:02.00]\n[00:03.00] b');
  assert.deepEqual(
    lyricsWindow(lines, 1).map((row) => row.text),
    ['a', '♪', 'b']
  );
  assert.deepEqual(
    lyricsWindow(lines, -1).map((row) => [row.text, row.role]),
    [
      ['a', 'next'],
      ['b', 'next']
    ]
  );
  assert.deepEqual(lyricsWindow([], 0), []);
});
