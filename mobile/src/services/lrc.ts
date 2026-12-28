/**
 * Parser for synced lyrics in the LRC format ("[01:23.45] some words"). Everything here is pure
 * and bounded: the text comes from an outside service, so its size and line count are capped and
 * anything that is not a timed line is ignored.
 */
export type LyricLine = {
  /** Seconds from the start of the track. */
  timeSec: number;
  /** The words; '' for a gap such as an instrumental part. */
  text: string;
};

export const MAX_LRC_CHARS = 200_000;
export const MAX_LYRIC_LINES = 1500;
export const MAX_LYRIC_LINE_LENGTH = 200;
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

const TIME_TAG = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/;
const OFFSET_TAG = /^\[offset:\s*([+-]?\d{1,7})\s*\]$/i;
/** Enhanced LRC puts a time before each word: "<00:12.30>word". Those are dropped. */
const WORD_TAG = /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g;

const toSeconds = (minutes: string, seconds: string, fraction: string | undefined): number => {
  const fractional = fraction ? Number(`0.${fraction}`) : 0;
  return Number(minutes) * SECONDS_PER_MINUTE + Number(seconds) + fractional;
};

const readOffsetSec = (lines: readonly string[]): number => {
  for (const line of lines) {
    const match = OFFSET_TAG.exec(line.trim());
    // A positive offset makes the words show sooner, so it is taken off every time.
    if (match) return Number(match[1]) / MS_PER_SECOND;
  }
  return 0;
};

/** Timed lines, sorted by time. Metadata tags, lines without a time and bad input give nothing. */
export const parseLrc = (input: unknown): LyricLine[] => {
  if (typeof input !== 'string' || input.length === 0 || input.length > MAX_LRC_CHARS) return [];
  const rawLines = input.split(/\r?\n/);
  const offsetSec = readOffsetSec(rawLines);
  const lines: LyricLine[] = [];
  for (const raw of rawLines) {
    let rest = raw.trim();
    const times: number[] = [];
    for (let match = TIME_TAG.exec(rest); match; match = TIME_TAG.exec(rest)) {
      times.push(toSeconds(match[1], match[2], match[3]));
      rest = rest.slice(match[0].length).trimStart();
    }
    if (times.length === 0) continue;
    const text = rest
      .replace(WORD_TAG, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_LYRIC_LINE_LENGTH);
    for (const time of times) {
      const timeSec = Math.max(0, time - offsetSec);
      if (!Number.isFinite(timeSec)) continue;
      lines.push({ timeSec, text });
      if (lines.length >= MAX_LYRIC_LINES) break;
    }
    if (lines.length >= MAX_LYRIC_LINES) break;
  }
  // Array.prototype.sort is stable, so lines with the same time keep the order they had.
  return lines.sort((a, b) => a.timeSec - b.timeSec);
};

/** Index of the line being sung at `positionSec`, or -1 before the first line. */
export const currentLineIndex = (
  lines: readonly LyricLine[],
  positionSec: number | null
): number => {
  if (positionSec === null || !Number.isFinite(positionSec) || lines.length === 0) return -1;
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (lines[middle].timeSec <= positionSec) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
};

export type LyricRow = { key: number; text: string; role: 'past' | 'current' | 'next' };

/** What to draw: a few lines around the current one. Gaps are skipped except under the cursor. */
export const lyricsWindow = (
  lines: readonly LyricLine[],
  index: number,
  before = 1,
  after = 2
): LyricRow[] => {
  const rows: LyricRow[] = [];
  const pushIf = (at: number, role: LyricRow['role']) => {
    const line = lines[at];
    if (line && (line.text.length > 0 || role === 'current')) {
      rows.push({ key: at, text: line.text || '♪', role });
    }
  };
  for (let at = Math.max(0, index - before); at < index; at += 1) pushIf(at, 'past');
  if (index >= 0) pushIf(index, 'current');
  for (let at = index + 1, shown = 0; at < lines.length && shown < after; at += 1) {
    if (lines[at].text.length === 0) continue;
    pushIf(at, 'next');
    shown += 1;
  }
  return rows;
};
