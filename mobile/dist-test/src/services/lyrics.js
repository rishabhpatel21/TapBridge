"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.serializeLyricsEnabled = exports.parseLyricsEnabled = exports.createLyricsCache = exports.fetchLyrics = exports.pickSearchResult = exports.buildSearchUrl = exports.buildGetUrl = exports.trackKey = exports.trackForLyrics = exports.FAILED_TTL_MS = exports.NOT_FOUND_TTL_MS = exports.MAX_CACHED_TRACKS = exports.LYRICS_STORAGE_KEY = exports.DURATION_TOLERANCE_SEC = exports.MAX_SEARCH_RESULTS = exports.MAX_RESPONSE_CHARS = exports.LYRICS_TIMEOUT_MS = exports.LRCLIB_ORIGIN = void 0;
const lrc_1 = require("./lrc");
/**
 * Synced lyrics from LRCLIB (https://lrclib.net). The phone asks for the song that is playing,
 * sending only its title, artist, album and length, and nothing that identifies the phone or the
 * PC. Failing, slow or empty answers all mean "no lyrics": nothing is shown and nothing breaks.
 */
exports.LRCLIB_ORIGIN = 'https://lrclib.net';
exports.LYRICS_TIMEOUT_MS = 4000;
/** Bigger answers are dropped; a real lyrics file is a few kilobytes. */
exports.MAX_RESPONSE_CHARS = 500_000;
exports.MAX_SEARCH_RESULTS = 20;
/** LRCLIB itself matches a length within 2 s; a search hit may be a little further off. */
exports.DURATION_TOLERANCE_SEC = 5;
exports.LYRICS_STORAGE_KEY = 'tapbridge_lyrics_v1';
exports.MAX_CACHED_TRACKS = 30;
exports.NOT_FOUND_TTL_MS = 10 * 60 * 1000;
exports.FAILED_TTL_MS = 60 * 1000;
/** Browsers play video titles, not songs: they are never looked up. */
const BROWSER_APP = /^(chrome|chromium|edge|msedge|firefox|brave|opera|vivaldi|arc|safari|zen)\b/i;
/** The playing track, when it is a song that can be looked up; null for anything else. */
const trackForLyrics = (player) => {
    const title = player.title.trim();
    const artist = player.artist.trim();
    if (!title || !artist)
        return null;
    if (BROWSER_APP.test(player.app.trim()))
        return null;
    if (player.durationSec === null || !(player.durationSec > 0))
        return null;
    return { title, artist, album: (player.album ?? '').trim(), durationSec: player.durationSec };
};
exports.trackForLyrics = trackForLyrics;
const trackKey = (track) => [track.title, track.artist, track.album, track.durationSec].join('\u0000');
exports.trackKey = trackKey;
const enc = encodeURIComponent;
const buildGetUrl = (track) => `${exports.LRCLIB_ORIGIN}/api/get?track_name=${enc(track.title)}&artist_name=${enc(track.artist)}` +
    `&album_name=${enc(track.album)}&duration=${Math.round(track.durationSec)}`;
exports.buildGetUrl = buildGetUrl;
const buildSearchUrl = (track) => `${exports.LRCLIB_ORIGIN}/api/search?track_name=${enc(track.title)}&artist_name=${enc(track.artist)}`;
exports.buildSearchUrl = buildSearchUrl;
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const normalize = (value) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const syncedOf = (entry) => isObject(entry) && typeof entry.syncedLyrics === 'string' ? entry.syncedLyrics : '';
/**
 * The best search hit that has timed lyrics: the same title, a length close to the track's, and
 * the closest length first. A hit for another song is never used, so the lyrics shown are right
 * or absent.
 */
const pickSearchResult = (results, track) => {
    if (!Array.isArray(results))
        return '';
    const wanted = normalize(track.title);
    let best = '';
    let bestGap = Number.POSITIVE_INFINITY;
    for (const entry of results.slice(0, exports.MAX_SEARCH_RESULTS)) {
        if (!isObject(entry) || !syncedOf(entry))
            continue;
        const name = typeof entry.trackName === 'string' ? entry.trackName : '';
        if (normalize(name) !== wanted)
            continue;
        const duration = typeof entry.duration === 'number' ? entry.duration : Number.NaN;
        const gap = Math.abs(duration - track.durationSec);
        if (!(gap <= exports.DURATION_TOLERANCE_SEC) || gap >= bestGap)
            continue;
        best = syncedOf(entry);
        bestGap = gap;
    }
    return best;
};
exports.pickSearchResult = pickSearchResult;
const getJson = async (url, deps) => {
    const fetchFn = deps.fetchFn ?? fetch;
    const timeoutMs = deps.timeoutMs ?? exports.LYRICS_TIMEOUT_MS;
    const controller = new AbortController();
    let timer;
    // The race also ends a request that ignores the abort signal.
    const timedOut = new Promise((resolve) => {
        timer = setTimeout(() => {
            controller.abort();
            resolve({ status: 'failed' });
        }, timeoutMs);
    });
    const request = (async () => {
        try {
            const response = await fetchFn(url, {
                method: 'GET',
                headers: { Accept: 'application/json' },
                credentials: 'omit',
                signal: controller.signal
            });
            if (response.status === 404)
                return { status: 'missing' };
            if (!response.ok)
                return { status: 'failed' };
            const text = await response.text();
            if (text.length > exports.MAX_RESPONSE_CHARS)
                return { status: 'failed' };
            return { status: 'ok', json: JSON.parse(text) };
        }
        catch {
            return { status: 'failed' };
        }
    })();
    try {
        return await Promise.race([request, timedOut]);
    }
    finally {
        if (timer)
            clearTimeout(timer);
    }
};
const resultFrom = (synced) => {
    const lines = (0, lrc_1.parseLrc)(synced);
    return lines.length > 0 ? { kind: 'found', lines } : null;
};
/**
 * Looks the track up: an exact match by title, artist, album and length first, a search second.
 * `failed` means the service could not be reached in time (worth trying again later); `none`
 * means it answered and has no timed lyrics for this song.
 */
const fetchLyrics = async (track, deps = {}) => {
    let failed = false;
    if (track.album) {
        const exact = await getJson((0, exports.buildGetUrl)(track), deps);
        if (exact.status === 'ok') {
            const found = resultFrom(syncedOf(exact.json));
            if (found)
                return found;
        }
        else if (exact.status === 'failed')
            failed = true;
    }
    const searched = await getJson((0, exports.buildSearchUrl)(track), deps);
    if (searched.status === 'ok') {
        const found = resultFrom((0, exports.pickSearchResult)(searched.json, track));
        if (found)
            return found;
        return { kind: 'none' };
    }
    return searched.status === 'failed' || failed ? { kind: 'failed' } : { kind: 'none' };
};
exports.fetchLyrics = fetchLyrics;
const createLyricsCache = (now = Date.now) => {
    const entries = new Map();
    return {
        get: (key) => {
            const entry = entries.get(key);
            if (!entry)
                return undefined;
            if (entry.expiresAt <= now()) {
                entries.delete(key);
                return undefined;
            }
            // Re-insert so the most recently used track is the last to be dropped.
            entries.delete(key);
            entries.set(key, entry);
            return entry.result;
        },
        set: (key, result) => {
            const ttl = result.kind === 'found'
                ? Number.POSITIVE_INFINITY
                : result.kind === 'none'
                    ? exports.NOT_FOUND_TTL_MS
                    : exports.FAILED_TTL_MS;
            entries.delete(key);
            entries.set(key, { result, expiresAt: now() + ttl });
            while (entries.size > exports.MAX_CACHED_TRACKS) {
                const oldest = entries.keys().next().value;
                if (oldest === undefined)
                    break;
                entries.delete(oldest);
            }
        },
        clear: () => entries.clear()
    };
};
exports.createLyricsCache = createLyricsCache;
/** The on/off choice kept on this phone. On unless it was turned off. */
const parseLyricsEnabled = (raw) => {
    if (!raw)
        return true;
    try {
        const parsed = JSON.parse(raw);
        return !(isObject(parsed) && parsed.enabled === false);
    }
    catch {
        return true;
    }
};
exports.parseLyricsEnabled = parseLyricsEnabled;
const serializeLyricsEnabled = (enabled) => JSON.stringify({ enabled });
exports.serializeLyricsEnabled = serializeLyricsEnabled;
