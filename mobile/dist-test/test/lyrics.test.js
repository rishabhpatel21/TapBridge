"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const lyrics_1 = require("../src/services/lyrics");
const TRACK = {
    title: 'Song & Dance',
    artist: 'The Band',
    album: 'Big Album',
    durationSec: 200
};
const SYNCED = '[00:01.00] hello\n[00:05.00] world';
const respond = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
});
const scripted = (answers) => {
    const calls = [];
    const fetchFn = ((url, init) => {
        calls.push({ url, init });
        const next = answers[calls.length - 1];
        if (next === 'hang')
            return new Promise(() => undefined);
        if (next instanceof Error)
            return Promise.reject(next);
        return Promise.resolve(next ?? respond(404, {}));
    });
    return { fetchFn, calls };
};
(0, node_test_1.default)('trackForLyrics needs a title, an artist and a length, and skips browsers', () => {
    const base = { app: 'Spotify', title: 'T', artist: 'A', album: 'L', durationSec: 100 };
    strict_1.default.deepEqual((0, lyrics_1.trackForLyrics)(base), {
        title: 'T',
        artist: 'A',
        album: 'L',
        durationSec: 100
    });
    strict_1.default.equal((0, lyrics_1.trackForLyrics)({ ...base, title: ' ' }), null);
    strict_1.default.equal((0, lyrics_1.trackForLyrics)({ ...base, artist: '' }), null);
    strict_1.default.equal((0, lyrics_1.trackForLyrics)({ ...base, durationSec: null }), null);
    strict_1.default.equal((0, lyrics_1.trackForLyrics)({ ...base, durationSec: 0 }), null);
    for (const app of ['Chrome', 'Msedge', 'Firefox', 'Brave', 'Safari']) {
        strict_1.default.equal((0, lyrics_1.trackForLyrics)({ ...base, app }), null, app);
    }
    strict_1.default.equal((0, lyrics_1.trackForLyrics)({ ...base, album: undefined })?.album, '');
});
(0, node_test_1.default)('the URLs carry only the track fields, encoded', () => {
    const get = (0, lyrics_1.buildGetUrl)(TRACK);
    strict_1.default.ok(get.startsWith(`${lyrics_1.LRCLIB_ORIGIN}/api/get?`));
    strict_1.default.ok(get.includes('track_name=Song%20%26%20Dance'));
    strict_1.default.ok(get.includes('artist_name=The%20Band'));
    strict_1.default.ok(get.includes('album_name=Big%20Album'));
    strict_1.default.ok(get.endsWith('duration=200'));
    const search = (0, lyrics_1.buildSearchUrl)(TRACK);
    strict_1.default.ok(search.startsWith(`${lyrics_1.LRCLIB_ORIGIN}/api/search?`));
    strict_1.default.equal(search.includes('album_name'), false);
    const hostile = (0, lyrics_1.buildGetUrl)({ ...TRACK, title: 'a&b=c#d?e/../' });
    strict_1.default.equal(new URL(hostile).host, 'lrclib.net');
    strict_1.default.equal(new URL(hostile).searchParams.get('track_name'), 'a&b=c#d?e/../');
});
(0, node_test_1.default)('trackKey differs when any field differs', () => {
    const keys = new Set([
        (0, lyrics_1.trackKey)(TRACK),
        (0, lyrics_1.trackKey)({ ...TRACK, title: 'x' }),
        (0, lyrics_1.trackKey)({ ...TRACK, artist: 'x' }),
        (0, lyrics_1.trackKey)({ ...TRACK, album: 'x' }),
        (0, lyrics_1.trackKey)({ ...TRACK, durationSec: 201 })
    ]);
    strict_1.default.equal(keys.size, 5);
});
(0, node_test_1.default)('an exact match is used and nothing else is asked', async () => {
    const { fetchFn, calls } = scripted([respond(200, { syncedLyrics: SYNCED })]);
    const result = await (0, lyrics_1.fetchLyrics)(TRACK, { fetchFn });
    strict_1.default.equal(result.kind, 'found');
    strict_1.default.equal(result.kind === 'found' && result.lines.length, 2);
    strict_1.default.equal(calls.length, 1);
    strict_1.default.equal(calls[0].init?.credentials, 'omit');
    strict_1.default.equal(calls[0].init?.method, 'GET');
    strict_1.default.deepEqual(calls[0].init?.headers, { Accept: 'application/json' });
    strict_1.default.equal(calls[0].init?.body, undefined);
});
(0, node_test_1.default)('a 404 on the exact match falls back to a search', async () => {
    const { fetchFn, calls } = scripted([
        respond(404, { message: 'x' }),
        respond(200, [{ trackName: 'Song & Dance', duration: 201, syncedLyrics: SYNCED }])
    ]);
    const result = await (0, lyrics_1.fetchLyrics)(TRACK, { fetchFn });
    strict_1.default.equal(result.kind, 'found');
    strict_1.default.equal(calls.length, 2);
    strict_1.default.ok(calls[1].url.includes('/api/search?'));
});
(0, node_test_1.default)('with no album it goes straight to the search', async () => {
    const { fetchFn, calls } = scripted([
        respond(200, [{ trackName: 'Song & Dance', duration: 200, syncedLyrics: SYNCED }])
    ]);
    const result = await (0, lyrics_1.fetchLyrics)({ ...TRACK, album: '' }, { fetchFn });
    strict_1.default.equal(result.kind, 'found');
    strict_1.default.equal(calls.length, 1);
    strict_1.default.ok(calls[0].url.includes('/api/search?'));
});
(0, node_test_1.default)('pickSearchResult takes the closest length of the same song and ignores others', () => {
    const results = [
        { trackName: 'Other Song', duration: 200, syncedLyrics: '[00:01.00] wrong' },
        { trackName: 'song & dance!', duration: 204, syncedLyrics: '[00:01.00] far' },
        { trackName: 'Song & Dance', duration: 199, syncedLyrics: '[00:01.00] near' },
        { trackName: 'Song & Dance', duration: 200, syncedLyrics: '' },
        { trackName: 'Song & Dance', duration: 400, syncedLyrics: '[00:01.00] long' },
        null,
        'text'
    ];
    strict_1.default.equal((0, lyrics_1.pickSearchResult)(results, TRACK), '[00:01.00] near');
    strict_1.default.equal((0, lyrics_1.pickSearchResult)([results[0], results[4]], TRACK), '');
    strict_1.default.equal((0, lyrics_1.pickSearchResult)('nope', TRACK), '');
    strict_1.default.equal((0, lyrics_1.pickSearchResult)([{ trackName: 'Song & Dance', syncedLyrics: SYNCED }], TRACK), '');
});
(0, node_test_1.default)('no match anywhere is none, not a failure', async () => {
    const { fetchFn } = scripted([respond(404, {}), respond(200, [])]);
    strict_1.default.deepEqual(await (0, lyrics_1.fetchLyrics)(TRACK, { fetchFn }), { kind: 'none' });
});
(0, node_test_1.default)('plain lyrics without timing are not shown', async () => {
    const { fetchFn } = scripted([
        respond(200, { plainLyrics: 'words', syncedLyrics: null }),
        respond(200, [{ trackName: 'Song & Dance', duration: 200, plainLyrics: 'words' }])
    ]);
    strict_1.default.deepEqual(await (0, lyrics_1.fetchLyrics)(TRACK, { fetchFn }), { kind: 'none' });
});
(0, node_test_1.default)('a network error, a server error and bad JSON all fail quietly', async () => {
    const cases = [
        [new Error('offline'), new Error('offline')],
        [respond(500, 'oops'), respond(503, 'oops')],
        [respond(200, '{not json'), respond(200, 'also not json')]
    ];
    for (const answers of cases) {
        const { fetchFn } = scripted(answers);
        strict_1.default.deepEqual(await (0, lyrics_1.fetchLyrics)(TRACK, { fetchFn }), { kind: 'failed' });
    }
});
(0, node_test_1.default)('a request that never answers ends at the timeout', async () => {
    const { fetchFn, calls } = scripted(['hang', 'hang']);
    const started = Date.now();
    const result = await (0, lyrics_1.fetchLyrics)(TRACK, { fetchFn, timeoutMs: 30 });
    strict_1.default.deepEqual(result, { kind: 'failed' });
    strict_1.default.ok(Date.now() - started < 1000);
    strict_1.default.equal(calls.length, 2);
});
(0, node_test_1.default)('a failed exact match still lets the search find the lyrics', async () => {
    const { fetchFn } = scripted([
        new Error('offline'),
        respond(200, [{ trackName: 'Song & Dance', duration: 200, syncedLyrics: SYNCED }])
    ]);
    strict_1.default.equal((await (0, lyrics_1.fetchLyrics)(TRACK, { fetchFn })).kind, 'found');
});
(0, node_test_1.default)('an oversized answer is dropped', async () => {
    const huge = JSON.stringify({ syncedLyrics: 'x'.repeat(lyrics_1.MAX_RESPONSE_CHARS) });
    const { fetchFn } = scripted([respond(200, huge), respond(200, huge)]);
    strict_1.default.deepEqual(await (0, lyrics_1.fetchLyrics)(TRACK, { fetchFn }), { kind: 'failed' });
});
(0, node_test_1.default)('answers that are not shaped as expected give nothing and do not throw', async () => {
    const { fetchFn } = scripted([respond(200, 'null'), respond(200, '{"a":1}')]);
    strict_1.default.deepEqual(await (0, lyrics_1.fetchLyrics)(TRACK, { fetchFn }), { kind: 'none' });
});
(0, node_test_1.default)('the cache keeps found lyrics, expires misses and failures, and stays small', () => {
    let time = 1000;
    const cache = (0, lyrics_1.createLyricsCache)(() => time);
    cache.set('found', { kind: 'found', lines: [{ timeSec: 1, text: 'a' }] });
    cache.set('none', { kind: 'none' });
    cache.set('failed', { kind: 'failed' });
    strict_1.default.equal(cache.get('found')?.kind, 'found');
    strict_1.default.equal(cache.get('none')?.kind, 'none');
    time += lyrics_1.FAILED_TTL_MS + 1;
    strict_1.default.equal(cache.get('failed'), undefined);
    strict_1.default.equal(cache.get('none')?.kind, 'none');
    time += lyrics_1.NOT_FOUND_TTL_MS;
    strict_1.default.equal(cache.get('none'), undefined);
    strict_1.default.equal(cache.get('found')?.kind, 'found');
    strict_1.default.equal(cache.get('unknown'), undefined);
});
(0, node_test_1.default)('the cache drops the least recently used track beyond its limit', () => {
    const cache = (0, lyrics_1.createLyricsCache)();
    for (let i = 0; i < lyrics_1.MAX_CACHED_TRACKS; i += 1)
        cache.set(`t${i}`, { kind: 'none' });
    cache.get('t0');
    cache.set('extra', { kind: 'none' });
    strict_1.default.ok(cache.get('t0'));
    strict_1.default.equal(cache.get('t1'), undefined);
    strict_1.default.ok(cache.get('extra'));
    cache.clear();
    strict_1.default.equal(cache.get('t0'), undefined);
});
(0, node_test_1.default)('the lyrics switch is on by default and only an explicit off turns it off', () => {
    strict_1.default.equal((0, lyrics_1.parseLyricsEnabled)(null), true);
    strict_1.default.equal((0, lyrics_1.parseLyricsEnabled)(undefined), true);
    strict_1.default.equal((0, lyrics_1.parseLyricsEnabled)(''), true);
    strict_1.default.equal((0, lyrics_1.parseLyricsEnabled)('not json'), true);
    strict_1.default.equal((0, lyrics_1.parseLyricsEnabled)('{"enabled":"no"}'), true);
    strict_1.default.equal((0, lyrics_1.parseLyricsEnabled)((0, lyrics_1.serializeLyricsEnabled)(true)), true);
    strict_1.default.equal((0, lyrics_1.parseLyricsEnabled)((0, lyrics_1.serializeLyricsEnabled)(false)), false);
});
