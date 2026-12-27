import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FAILED_TTL_MS,
  LRCLIB_ORIGIN,
  MAX_CACHED_TRACKS,
  MAX_RESPONSE_CHARS,
  NOT_FOUND_TTL_MS,
  type LyricsTrack,
  buildGetUrl,
  buildSearchUrl,
  createLyricsCache,
  fetchLyrics,
  parseLyricsEnabled,
  pickSearchResult,
  serializeLyricsEnabled,
  trackForLyrics,
  trackKey
} from '../src/services/lyrics';

const TRACK: LyricsTrack = {
  title: 'Song & Dance',
  artist: 'The Band',
  album: 'Big Album',
  durationSec: 200
};
const SYNCED = '[00:01.00] hello\n[00:05.00] world';

const respond = (status: number, body: unknown): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
  }) as unknown as Response;

type Call = { url: string; init?: RequestInit };

const scripted = (answers: Array<Response | Error | 'hang'>) => {
  const calls: Call[] = [];
  const fetchFn = ((url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const next = answers[calls.length - 1];
    if (next === 'hang') return new Promise<Response>(() => undefined);
    if (next instanceof Error) return Promise.reject(next);
    return Promise.resolve(next ?? respond(404, {}));
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
};

test('trackForLyrics needs a title, an artist and a length, and skips browsers', () => {
  const base = { app: 'Spotify', title: 'T', artist: 'A', album: 'L', durationSec: 100 };
  assert.deepEqual(trackForLyrics(base), {
    title: 'T',
    artist: 'A',
    album: 'L',
    durationSec: 100
  });
  assert.equal(trackForLyrics({ ...base, title: ' ' }), null);
  assert.equal(trackForLyrics({ ...base, artist: '' }), null);
  assert.equal(trackForLyrics({ ...base, durationSec: null }), null);
  assert.equal(trackForLyrics({ ...base, durationSec: 0 }), null);
  for (const app of ['Chrome', 'Msedge', 'Firefox', 'Brave', 'Safari']) {
    assert.equal(trackForLyrics({ ...base, app }), null, app);
  }
  assert.equal(trackForLyrics({ ...base, album: undefined })?.album, '');
});

test('the URLs carry only the track fields, encoded', () => {
  const get = buildGetUrl(TRACK);
  assert.ok(get.startsWith(`${LRCLIB_ORIGIN}/api/get?`));
  assert.ok(get.includes('track_name=Song%20%26%20Dance'));
  assert.ok(get.includes('artist_name=The%20Band'));
  assert.ok(get.includes('album_name=Big%20Album'));
  assert.ok(get.endsWith('duration=200'));
  const search = buildSearchUrl(TRACK);
  assert.ok(search.startsWith(`${LRCLIB_ORIGIN}/api/search?`));
  assert.equal(search.includes('album_name'), false);
  const hostile = buildGetUrl({ ...TRACK, title: 'a&b=c#d?e/../' });
  assert.equal(new URL(hostile).host, 'lrclib.net');
  assert.equal(new URL(hostile).searchParams.get('track_name'), 'a&b=c#d?e/../');
});

test('trackKey differs when any field differs', () => {
  const keys = new Set([
    trackKey(TRACK),
    trackKey({ ...TRACK, title: 'x' }),
    trackKey({ ...TRACK, artist: 'x' }),
    trackKey({ ...TRACK, album: 'x' }),
    trackKey({ ...TRACK, durationSec: 201 })
  ]);
  assert.equal(keys.size, 5);
});

test('an exact match is used and nothing else is asked', async () => {
  const { fetchFn, calls } = scripted([respond(200, { syncedLyrics: SYNCED })]);
  const result = await fetchLyrics(TRACK, { fetchFn });
  assert.equal(result.kind, 'found');
  assert.equal(result.kind === 'found' && result.lines.length, 2);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init?.credentials, 'omit');
  assert.equal(calls[0].init?.method, 'GET');
  assert.deepEqual(calls[0].init?.headers, { Accept: 'application/json' });
  assert.equal(calls[0].init?.body, undefined);
});

test('a 404 on the exact match falls back to a search', async () => {
  const { fetchFn, calls } = scripted([
    respond(404, { message: 'x' }),
    respond(200, [{ trackName: 'Song & Dance', duration: 201, syncedLyrics: SYNCED }])
  ]);
  const result = await fetchLyrics(TRACK, { fetchFn });
  assert.equal(result.kind, 'found');
  assert.equal(calls.length, 2);
  assert.ok(calls[1].url.includes('/api/search?'));
});

test('with no album it goes straight to the search', async () => {
  const { fetchFn, calls } = scripted([
    respond(200, [{ trackName: 'Song & Dance', duration: 200, syncedLyrics: SYNCED }])
  ]);
  const result = await fetchLyrics({ ...TRACK, album: '' }, { fetchFn });
  assert.equal(result.kind, 'found');
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.includes('/api/search?'));
});

test('pickSearchResult takes the closest length of the same song and ignores others', () => {
  const results = [
    { trackName: 'Other Song', duration: 200, syncedLyrics: '[00:01.00] wrong' },
    { trackName: 'song & dance!', duration: 204, syncedLyrics: '[00:01.00] far' },
    { trackName: 'Song & Dance', duration: 199, syncedLyrics: '[00:01.00] near' },
    { trackName: 'Song & Dance', duration: 200, syncedLyrics: '' },
    { trackName: 'Song & Dance', duration: 400, syncedLyrics: '[00:01.00] long' },
    null,
    'text'
  ];
  assert.equal(pickSearchResult(results, TRACK), '[00:01.00] near');
  assert.equal(pickSearchResult([results[0], results[4]], TRACK), '');
  assert.equal(pickSearchResult('nope', TRACK), '');
  assert.equal(pickSearchResult([{ trackName: 'Song & Dance', syncedLyrics: SYNCED }], TRACK), '');
});

test('no match anywhere is none, not a failure', async () => {
  const { fetchFn } = scripted([respond(404, {}), respond(200, [])]);
  assert.deepEqual(await fetchLyrics(TRACK, { fetchFn }), { kind: 'none' });
});

test('plain lyrics without timing are not shown', async () => {
  const { fetchFn } = scripted([
    respond(200, { plainLyrics: 'words', syncedLyrics: null }),
    respond(200, [{ trackName: 'Song & Dance', duration: 200, plainLyrics: 'words' }])
  ]);
  assert.deepEqual(await fetchLyrics(TRACK, { fetchFn }), { kind: 'none' });
});

test('a network error, a server error and bad JSON all fail quietly', async () => {
  const cases: Array<Array<Response | Error>> = [
    [new Error('offline'), new Error('offline')],
    [respond(500, 'oops'), respond(503, 'oops')],
    [respond(200, '{not json'), respond(200, 'also not json')]
  ];
  for (const answers of cases) {
    const { fetchFn } = scripted(answers);
    assert.deepEqual(await fetchLyrics(TRACK, { fetchFn }), { kind: 'failed' });
  }
});

test('a request that never answers ends at the timeout', async () => {
  const { fetchFn, calls } = scripted(['hang', 'hang']);
  const started = Date.now();
  const result = await fetchLyrics(TRACK, { fetchFn, timeoutMs: 30 });
  assert.deepEqual(result, { kind: 'failed' });
  assert.ok(Date.now() - started < 1000);
  assert.equal(calls.length, 2);
});

test('a failed exact match still lets the search find the lyrics', async () => {
  const { fetchFn } = scripted([
    new Error('offline'),
    respond(200, [{ trackName: 'Song & Dance', duration: 200, syncedLyrics: SYNCED }])
  ]);
  assert.equal((await fetchLyrics(TRACK, { fetchFn })).kind, 'found');
});

test('an oversized answer is dropped', async () => {
  const huge = JSON.stringify({ syncedLyrics: 'x'.repeat(MAX_RESPONSE_CHARS) });
  const { fetchFn } = scripted([respond(200, huge), respond(200, huge)]);
  assert.deepEqual(await fetchLyrics(TRACK, { fetchFn }), { kind: 'failed' });
});

test('answers that are not shaped as expected give nothing and do not throw', async () => {
  const { fetchFn } = scripted([respond(200, 'null'), respond(200, '{"a":1}')]);
  assert.deepEqual(await fetchLyrics(TRACK, { fetchFn }), { kind: 'none' });
});

test('the cache keeps found lyrics, expires misses and failures, and stays small', () => {
  let time = 1000;
  const cache = createLyricsCache(() => time);
  cache.set('found', { kind: 'found', lines: [{ timeSec: 1, text: 'a' }] });
  cache.set('none', { kind: 'none' });
  cache.set('failed', { kind: 'failed' });
  assert.equal(cache.get('found')?.kind, 'found');
  assert.equal(cache.get('none')?.kind, 'none');
  time += FAILED_TTL_MS + 1;
  assert.equal(cache.get('failed'), undefined);
  assert.equal(cache.get('none')?.kind, 'none');
  time += NOT_FOUND_TTL_MS;
  assert.equal(cache.get('none'), undefined);
  assert.equal(cache.get('found')?.kind, 'found');
  assert.equal(cache.get('unknown'), undefined);
});

test('the cache drops the least recently used track beyond its limit', () => {
  const cache = createLyricsCache();
  for (let i = 0; i < MAX_CACHED_TRACKS; i += 1) cache.set(`t${i}`, { kind: 'none' });
  cache.get('t0');
  cache.set('extra', { kind: 'none' });
  assert.ok(cache.get('t0'));
  assert.equal(cache.get('t1'), undefined);
  assert.ok(cache.get('extra'));
  cache.clear();
  assert.equal(cache.get('t0'), undefined);
});

test('the lyrics switch is on by default and only an explicit off turns it off', () => {
  assert.equal(parseLyricsEnabled(null), true);
  assert.equal(parseLyricsEnabled(undefined), true);
  assert.equal(parseLyricsEnabled(''), true);
  assert.equal(parseLyricsEnabled('not json'), true);
  assert.equal(parseLyricsEnabled('{"enabled":"no"}'), true);
  assert.equal(parseLyricsEnabled(serializeLyricsEnabled(true)), true);
  assert.equal(parseLyricsEnabled(serializeLyricsEnabled(false)), false);
});
