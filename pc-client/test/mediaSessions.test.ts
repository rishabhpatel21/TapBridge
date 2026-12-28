import test from 'node:test';
import assert from 'node:assert/strict';
import type { execFile } from 'child_process';
import {
  MAX_PLAYERS,
  buildControlCommand,
  buildListCommand,
  buildSeekCommand,
  controlPlayer,
  isValidSeekPosition,
  parseDarwinOutput,
  seekPlayer,
  friendlyAppName,
  isMediaCommand,
  isValidPlayerId,
  listPlayers,
  normalizePlayers,
  cleanArtwork,
  parsePlayerLines,
  parsePlayersJson,
  pickCurrentPlayer
} from '../src/mediaSessions';
import { MEDIA_HELPER_SCRIPT, type MediaHelper, type MediaHelperAnswer } from '../src/mediaHelper';
import { parseClientMessage } from '../src/protocol';

type Call = { file: string; args: string[]; env?: NodeJS.ProcessEnv };

type HelperCall = { op: 'list' | 'control' | 'seek'; playerId?: string; value?: string | number };

/** A stand-in for the Windows helper: records what it was asked and answers from a script. */
const fakeHelper = (
  calls: HelperCall[],
  answers: {
    rows?: unknown[];
    answer?: MediaHelperAnswer;
    fail?: boolean;
  } = {}
): MediaHelper => {
  const settle = async <T>(value: T): Promise<T> => {
    if (answers.fail) throw new Error('Helper did not answer');
    return value;
  };
  return {
    list: () => {
      calls.push({ op: 'list' });
      return settle(answers.rows ?? []);
    },
    control: (playerId, command) => {
      calls.push({ op: 'control', playerId, value: command });
      return settle(answers.answer ?? { status: 'ok', rows: answers.rows ?? null });
    },
    seek: (playerId, seconds) => {
      calls.push({ op: 'seek', playerId, value: seconds });
      return settle(answers.answer ?? { status: 'ok', rows: answers.rows ?? null });
    },
    dispose: () => undefined
  };
};

const fakeExec = (calls: Call[], respond: (call: Call) => string | Error) =>
  ((
    file: string,
    args: string[],
    opts: { env?: NodeJS.ProcessEnv },
    cb: (e: Error | null, out: string, err: string) => void
  ) => {
    const call = { file, args, env: opts.env };
    calls.push(call);
    const result = respond(call);
    setImmediate(() =>
      result instanceof Error ? cb(result, '', result.message) : cb(null, result, '')
    );
  }) as unknown as typeof execFile;

const SPOTIFY = { id: 'Spotify.exe', app: '', title: 'Song', artist: 'Band', state: 'Playing' };
const CHROME = { id: 'chrome.exe', app: '', title: 'A video', artist: 'Channel', state: 'Paused' };

test('friendly names come from process and package ids', () => {
  assert.equal(friendlyAppName('Spotify.exe'), 'Spotify');
  assert.equal(friendlyAppName('SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify'), 'Spotify');
  assert.equal(friendlyAppName('org.mpris.MediaPlayer2.vlc'), 'Vlc');
  assert.equal(friendlyAppName(''), 'Player');
});

test('players are normalized, de-duplicated and capped', () => {
  const rows = [
    SPOTIFY,
    { ...SPOTIFY, title: 'dup' },
    { id: '', title: 'no id' },
    { id: 'x'.repeat(500) },
    null,
    'text',
    { id: 'vlc', title: ' a   b ', state: 'weird' }
  ];
  const players = normalizePlayers(rows);
  assert.deepEqual(
    players.map((p) => p.id),
    ['Spotify.exe', 'vlc']
  );
  assert.equal(players[0].state, 'playing');
  assert.equal(players[0].app, 'Spotify');
  assert.equal(players[1].title, 'a b');
  assert.equal(players[1].state, 'unknown');
  const many = normalizePlayers(Array.from({ length: 40 }, (_, i) => ({ id: `p${i}` })));
  assert.equal(many.length, MAX_PLAYERS);
  assert.deepEqual(normalizePlayers('nope'), []);
});

test('JSON from the Windows script parses as an array or a single object', () => {
  assert.equal(parsePlayersJson(JSON.stringify([SPOTIFY, CHROME])).length, 2);
  assert.equal(parsePlayersJson(JSON.stringify(SPOTIFY)).length, 1);
  assert.deepEqual(parsePlayersJson('[]'), []);
  assert.deepEqual(parsePlayersJson('not json'), []);
  assert.deepEqual(parsePlayersJson('  '), []);
});

test('an album is kept, clipped and defaults to empty', () => {
  const [withAlbum, without] = normalizePlayers([
    { ...SPOTIFY, album: '  The   Album ' },
    { ...CHROME, id: 'other.exe' }
  ]);
  assert.equal(withAlbum.album, 'The Album');
  assert.equal(without.album, '');
  assert.equal(normalizePlayers([{ ...SPOTIFY, album: 'x'.repeat(500) }])[0].album.length, 120);
  assert.equal(normalizePlayers([{ ...SPOTIFY, album: 42 }])[0].album, '');
});

test('playerctl asks for the album', () => {
  const spec = buildListCommand('linux');
  assert.ok(spec?.args.some((arg) => arg.includes('{{markup_escape(album)}}')));
});

test('playerctl lines parse one player each and skip junk lines', () => {
  const out = `${JSON.stringify({ id: 'spotify', title: 'T', artist: 'A', state: 'Playing' })}\n{bad\n`;
  const players = parsePlayerLines(out);
  assert.equal(players.length, 1);
  assert.equal(players[0].state, 'playing');
});

test('the current player is the one playing, else the first', () => {
  const [a, b] = normalizePlayers([CHROME, SPOTIFY]);
  assert.equal(pickCurrentPlayer([a, b])?.id, 'Spotify.exe');
  assert.equal(pickCurrentPlayer([a])?.id, 'chrome.exe');
  assert.equal(pickCurrentPlayer([]), null);
});

test('only known commands and sane ids are accepted', () => {
  for (const ok of ['play_pause', 'play', 'pause', 'next', 'previous']) {
    assert.equal(isMediaCommand(ok), true, ok);
  }
  for (const bad of ['stop', 'volume', '', null, 5, 'next; calc']) {
    assert.equal(isMediaCommand(bad), false, String(bad));
  }
  assert.equal(isValidPlayerId('Spotify.exe'), true);
  assert.equal(isValidPlayerId(''), false);
  assert.equal(isValidPlayerId('x'.repeat(201)), false);
  assert.equal(isValidPlayerId(7), false);
});

test('Windows no longer has a one-shot command: its control goes through the helper', () => {
  assert.equal(buildListCommand('win32'), null);
  assert.equal(buildControlCommand('win32', 'Spotify.exe', 'next'), null);
  assert.equal(buildSeekCommand('win32', 'Spotify.exe', 30), null);
});

test('Linux control passes the player as a separate argument', () => {
  assert.deepEqual(buildControlCommand('linux', 'spotify', 'play_pause'), {
    file: 'playerctl',
    args: ['--player', 'spotify', 'play-pause']
  });
  assert.equal(buildControlCommand('freebsd', 'x', 'next'), null);
  assert.equal(buildListCommand('freebsd'), null);
  assert.equal(buildControlCommand('linux', '', 'next'), null);
});

test('listing returns players from the Windows helper', async () => {
  const calls: HelperCall[] = [];
  const result = await listPlayers({
    platform: 'win32',
    windowsHelper: fakeHelper(calls, { rows: [SPOTIFY, CHROME] })
  });
  assert.ok(result.ok);
  assert.equal(result.ok && result.value.length, 2);
  assert.equal(result.ok && result.value[0].app, 'Spotify');
  assert.deepEqual(calls, [{ op: 'list' }]);
});

test('listing is unsupported on other systems and reports failures', async () => {
  const unsupported = await listPlayers({ platform: 'freebsd' });
  assert.equal(unsupported.ok, false);
  const failures: string[] = [];
  const failed = await listPlayers({
    platform: 'win32',
    windowsHelper: fakeHelper([], { fail: true }),
    onFailure: (f) => failures.push(f.operation)
  });
  assert.equal(failed.ok, false);
  assert.equal(!failed.ok && failed.message, 'The PC could not read media players');
  assert.deepEqual(failures, ['list']);
});

test('playerctl with no players is an empty list, not an error', async () => {
  const result = await listPlayers({
    platform: 'linux',
    execFileFn: fakeExec([], () => new Error('No players found'))
  });
  assert.deepEqual(result, { ok: true, value: [] });
});

test('control makes one helper call and returns the refreshed list on Windows', async () => {
  const calls: HelperCall[] = [];
  const result = await controlPlayer('Spotify.exe', 'pause', {
    platform: 'win32',
    windowsHelper: fakeHelper(calls, { rows: [SPOTIFY] })
  });
  assert.deepEqual(calls, [{ op: 'control', playerId: 'Spotify.exe', value: 'pause' }]);
  assert.equal(result.ok, true);
  assert.equal(result.ok && result.value?.[0].app, 'Spotify');
});

test('control maps the Windows helper outcomes to errors', async () => {
  const run = (answer: MediaHelperAnswer, fail = false) =>
    controlPlayer('Spotify.exe', 'next', {
      platform: 'win32',
      windowsHelper: fakeHelper([], { answer, fail })
    });
  const gone = await run({ status: 'not_found', rows: null });
  assert.equal(!gone.ok && gone.code, 'player_not_found');
  assert.equal(!gone.ok && gone.message, 'That player is no longer running');
  const refused = await run({ status: 'failed', rows: null });
  assert.equal(!refused.ok && refused.code, 'action_failed');
  assert.equal(!refused.ok && refused.message, 'That player did not accept the command');
  const crashed = await run({ status: 'ok', rows: null }, true);
  assert.equal(!crashed.ok && crashed.code, 'action_failed');
  assert.equal(!crashed.ok && crashed.message, 'The PC could not control that player');
  const noList = await run({ status: 'ok', rows: null });
  assert.deepEqual(noList, { ok: true, value: null });
});

test('an invalid player id never reaches the Windows helper', async () => {
  const calls: HelperCall[] = [];
  const windowsHelper = fakeHelper(calls);
  for (const bad of ['', 'x'.repeat(201)]) {
    const result = await controlPlayer(bad, 'next', { platform: 'win32', windowsHelper });
    assert.equal(!result.ok && result.code, 'player_not_found');
  }
  assert.deepEqual(calls, []);
});

test('control on Linux runs playerctl for plain names and refuses option-like ids', async () => {
  const calls: Call[] = [];
  const ok = await controlPlayer('spotify', 'next', {
    platform: 'linux',
    execFileFn: fakeExec(calls, () => '')
  });
  assert.deepEqual(ok, { ok: true, value: null });
  assert.equal(calls.length, 1);
  for (const bad of ['--help', '-x', 'a b', 'a;b', '$(id)']) {
    const blocked = await controlPlayer(bad, 'next', {
      platform: 'linux',
      execFileFn: fakeExec(calls, () => '')
    });
    assert.equal(!blocked.ok && blocked.code, 'player_not_found', bad);
  }
  assert.equal(calls.length, 1); // nothing ran for the refused ids
  const gone = await controlPlayer('spotify', 'next', {
    platform: 'linux',
    execFileFn: fakeExec([], () => new Error('No players found'))
  });
  assert.equal(!gone.ok && gone.code, 'player_not_found');
});

test('protocol validates media messages', () => {
  assert.deepEqual(parseClientMessage({ type: 'media.list' }), {
    ok: true,
    message: { type: 'media.list' }
  });
  const good = parseClientMessage({
    type: 'media.control',
    payload: { playerId: 'Spotify.exe', command: 'next' }
  });
  assert.equal(good.ok, true);
  for (const payload of [
    undefined,
    { playerId: '', command: 'next' },
    { playerId: 'a', command: 'stop' },
    { playerId: 5, command: 'next' },
    { playerId: 'a' }
  ]) {
    const res = parseClientMessage({ type: 'media.control', payload });
    assert.equal(res.ok, false, JSON.stringify(payload));
  }
});

test('position and length are read in seconds or microseconds and bad values become null', () => {
  const [windows, linux, empty, negative, huge] = normalizePlayers([
    { id: 'a', positionSec: 134, durationSec: 173 },
    { id: 'b', positionUs: '134000000', lengthUs: '173000000' },
    { id: 'c', positionUs: '', lengthUs: '' },
    { id: 'd', positionSec: -5, durationSec: 'abc' },
    { id: 'e', positionSec: 1, durationSec: 999999999 }
  ]);
  assert.equal(windows.positionSec, 134);
  assert.equal(windows.durationSec, 173);
  assert.equal(linux.positionSec, 134);
  assert.equal(linux.durationSec, 173);
  assert.equal(empty.positionSec, null);
  assert.equal(empty.durationSec, null);
  assert.equal(negative.positionSec, null);
  assert.equal(negative.durationSec, null);
  assert.equal(huge.durationSec, null);
});

test('artwork keeps only https URLs and small base64 images', () => {
  const dataUri = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(cleanArtwork('https://i.scdn.co/image/abc'), 'https://i.scdn.co/image/abc');
  assert.equal(cleanArtwork(dataUri), dataUri);
  for (const bad of [
    'http://example.com/a.png',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html;base64,PGI+',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'https://a.com/x y',
    `https://a.com/${'x'.repeat(500)}`,
    `data:image/png;base64,${'A'.repeat(200_001)}`,
    42,
    null
  ]) {
    assert.equal(cleanArtwork(bad), '', String(bad).slice(0, 30));
  }
  const [player] = normalizePlayers([{ id: 'a', art: 'https://i.scdn.co/image/abc' }]);
  assert.equal(player.artwork, 'https://i.scdn.co/image/abc');
});

test('the Windows script reads the timeline and cover art and keeps both optional', () => {
  const script = MEDIA_HELPER_SCRIPT;
  for (const needle of ['GetTimelineProperties', 'Thumbnail.OpenReadAsync', 'DataReader']) {
    assert.ok(script.includes(needle), needle);
  }
  assert.match(script, /positionSec = \$pos/);
  assert.match(script, /durationSec = \$dur/);
  assert.match(script, /artwork = \$art/);
  // Each optional read sits in its own try so a player without them still lists.
  assert.ok((script.match(/\btry \{/g) ?? []).length >= 4);
});

test('a Windows list with position and artwork reaches the phone fields', async () => {
  const row = {
    ...SPOTIFY,
    positionSec: 42,
    durationSec: 200,
    artwork: 'data:image/jpeg;base64,AAAA'
  };
  const result = await listPlayers({
    platform: 'win32',
    windowsHelper: fakeHelper([], { rows: [row] })
  });
  assert.equal(result.ok, true);
  const first = result.ok ? result.value[0] : null;
  assert.equal(first?.positionSec, 42);
  assert.equal(first?.durationSec, 200);
  assert.equal(first?.artwork, 'data:image/jpeg;base64,AAAA');
});

test('macOS lists only Spotify and Music with fixed script text', () => {
  const spec = buildListCommand('darwin');
  assert.ok(spec);
  assert.equal(spec.file, 'osascript');
  const script = spec.args.join('\n');
  assert.ok(script.includes('application "Spotify"'));
  assert.ok(script.includes('application "Music"'));
  assert.equal(script.includes('System Events'), false);
  // Checks the app is running first so listing never launches it.
  assert.ok(script.includes('is running'));
});

test('macOS output rows become players and bad rows are dropped', () => {
  const output = [
    [
      'spotify',
      'Spotify',
      'Song',
      'Band',
      'playing',
      '42.5',
      '200',
      'https://i.scdn.co/image/a',
      'The Album'
    ].join('\t'),
    ['music', 'Music', 'Other', 'Artist', 'paused', '3', '180', '', ''].join('\t'),
    'not a row',
    ['rogue', 'Rogue', 'x', 'y', 'playing', '1', '2', '', ''].join('\t')
  ].join('\n');
  const players = parseDarwinOutput(output);
  assert.deepEqual(
    players.map((p) => [p.id, p.app, p.state, p.positionSec, p.durationSec]),
    [
      ['spotify', 'Spotify', 'playing', 43, 200],
      ['music', 'Music', 'paused', 3, 180]
    ]
  );
  assert.equal(players[0].artwork, 'https://i.scdn.co/image/a');
  assert.equal(players[0].album, 'The Album');
  assert.equal(players[1].album, '');
  assert.deepEqual(parseDarwinOutput(''), []);
});

test('macOS control only accepts the two known players and never uses the id as script text', () => {
  const spec = buildControlCommand('darwin', 'spotify', 'next');
  assert.ok(spec);
  assert.equal(spec.file, 'osascript');
  assert.ok(spec.args.join('\n').includes('next track'));
  assert.equal(buildControlCommand('darwin', 'music', 'play_pause')?.file, 'osascript');
  for (const bad of ['Spotify', 'x"; do shell script "id', 'chrome.exe', '']) {
    assert.equal(buildControlCommand('darwin', bad, 'next'), null, bad);
  }
});

test('seek positions must be whole seconds from 0 to 86400', () => {
  for (const good of [0, 1, 30, 86_400])
    assert.equal(isValidSeekPosition(good), true, String(good));
  for (const bad of [-1, 1.5, '5', 86_401, NaN, Infinity, null, undefined, {}]) {
    assert.equal(isValidSeekPosition(bad), false, String(bad));
  }
});

test('seek sends the position to the Windows helper as a number, not script text', async () => {
  const calls: HelperCall[] = [];
  const result = await seekPlayer('Spotify.exe', 4321, {
    platform: 'win32',
    windowsHelper: fakeHelper(calls)
  });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [{ op: 'seek', playerId: 'Spotify.exe', value: 4321 }]);
  assert.ok(MEDIA_HELPER_SCRIPT.includes('TryChangePlaybackPositionAsync'));
  assert.equal(MEDIA_HELPER_SCRIPT.includes('4321'), false);
});

test('seek uses playerctl on Linux and osascript arguments on macOS', () => {
  assert.deepEqual(buildSeekCommand('linux', 'spotify', 90), {
    file: 'playerctl',
    args: ['--player', 'spotify', 'position', '90']
  });
  assert.equal(buildSeekCommand('linux', '--all-players', 5), null);
  const mac = buildSeekCommand('darwin', 'music', 12);
  assert.ok(mac);
  assert.equal(mac.args[mac.args.length - 1], '12');
  assert.equal(mac.args.join('\n').includes('set player position'), true);
  assert.equal(buildSeekCommand('darwin', 'chrome', 12), null);
});

test('seek refuses bad positions and unsupported systems', async () => {
  assert.equal(buildSeekCommand('linux', 'x', -1), null);
  assert.equal(buildSeekCommand('linux', 'x', 1.5), null);
  assert.equal(buildSeekCommand('linux', '', 5), null);
  const result = await seekPlayer('x', 5, { platform: 'freebsd' });
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.code, 'unsupported_platform');
  const calls: HelperCall[] = [];
  for (const [id, position] of [
    ['x', -4],
    ['x', 1.5],
    ['', 5]
  ] as const) {
    const bad = await seekPlayer(id, position, {
      platform: 'win32',
      windowsHelper: fakeHelper(calls)
    });
    assert.equal(!bad.ok && bad.code, 'player_not_found');
  }
  assert.deepEqual(calls, []);
});

test('a Windows seek returns the refreshed list and maps not_found', async () => {
  const calls: HelperCall[] = [];
  const ok = await seekPlayer('Spotify.exe', 30, {
    platform: 'win32',
    windowsHelper: fakeHelper(calls, { rows: [SPOTIFY] })
  });
  assert.equal(ok.ok && ok.value?.length, 1);
  assert.equal(calls.length, 1);
  const gone = await seekPlayer('Spotify.exe', 30, {
    platform: 'win32',
    windowsHelper: fakeHelper([], { answer: { status: 'not_found', rows: null } })
  });
  assert.equal(!gone.ok && gone.code, 'player_not_found');
  const refused = await seekPlayer('Spotify.exe', 30, {
    platform: 'win32',
    windowsHelper: fakeHelper([], { answer: { status: 'failed', rows: null } })
  });
  assert.equal(!refused.ok && refused.code, 'action_failed');
  const crashed = await seekPlayer('Spotify.exe', 30, {
    platform: 'win32',
    windowsHelper: fakeHelper([], { fail: true })
  });
  assert.equal(!crashed.ok && crashed.message, 'The PC could not seek that player');
});

test('media.seek is parsed and validated', () => {
  const good = parseClientMessage({
    type: 'media.seek',
    payload: { playerId: 'spotify', positionSec: 42 }
  });
  assert.deepEqual(good, {
    ok: true,
    message: { type: 'media.seek', payload: { playerId: 'spotify', positionSec: 42 } }
  });
  for (const payload of [
    { playerId: 'spotify', positionSec: -1 },
    { playerId: 'spotify', positionSec: 1.5 },
    { playerId: 'spotify', positionSec: '5' },
    { playerId: '', positionSec: 5 },
    { positionSec: 5 },
    null
  ]) {
    const result = parseClientMessage({ type: 'media.seek', payload });
    assert.equal(result.ok, false, JSON.stringify(payload));
  }
});

test('a Windows call without a helper fails with the usual results and starts nothing', async () => {
  const failures: string[] = [];
  const onFailure = (f: { operation: string }) => failures.push(f.operation);
  const listed = await listPlayers({ platform: 'win32', onFailure });
  assert.equal(!listed.ok && listed.code, 'action_failed');
  const controlled = await controlPlayer('Spotify.exe', 'next', { platform: 'win32', onFailure });
  assert.equal(!controlled.ok && controlled.code, 'action_failed');
  const seeked = await seekPlayer('Spotify.exe', 5, { platform: 'win32', onFailure });
  assert.equal(!seeked.ok && seeked.code, 'action_failed');
  assert.deepEqual(failures, ['list', 'control', 'control']);
});
