import test from 'node:test';
import assert from 'node:assert/strict';
import type { execFile } from 'child_process';
import {
  COMMAND_ENV,
  MAX_PLAYERS,
  PLAYER_ID_ENV,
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
import { parseClientMessage } from '../src/protocol';

type Call = { file: string; args: string[]; env?: NodeJS.ProcessEnv };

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

test('the player id never appears in the Windows script text', () => {
  const evil = "x'; Remove-Item C:\\ -Recurse; '";
  const spec = buildControlCommand('win32', evil, 'next');
  assert.ok(spec);
  const script = Buffer.from(spec.args[spec.args.length - 1], 'base64').toString('utf16le');
  assert.equal(script.includes('Remove-Item'), false);
  assert.equal(spec.env?.[PLAYER_ID_ENV], evil);
  assert.equal(spec.env?.[COMMAND_ENV], 'next');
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

test('listing returns players from the Windows command', async () => {
  const calls: Call[] = [];
  const result = await listPlayers({
    platform: 'win32',
    execFileFn: fakeExec(calls, () => JSON.stringify([SPOTIFY, CHROME]))
  });
  assert.ok(result.ok);
  assert.equal(result.ok && result.value.length, 2);
  assert.equal(calls[0].file, 'powershell.exe');
});

test('listing is unsupported on other systems and reports failures', async () => {
  const unsupported = await listPlayers({ platform: 'freebsd' });
  assert.equal(unsupported.ok, false);
  const failures: string[] = [];
  const failed = await listPlayers({
    platform: 'win32',
    execFileFn: fakeExec([], () => new Error('boom')),
    onFailure: (f) => failures.push(f.operation)
  });
  assert.equal(failed.ok, false);
  assert.deepEqual(failures, ['list']);
});

test('playerctl with no players is an empty list, not an error', async () => {
  const result = await listPlayers({
    platform: 'linux',
    execFileFn: fakeExec([], () => new Error('No players found'))
  });
  assert.deepEqual(result, { ok: true, value: [] });
});

test('control starts one process and returns the refreshed list on Windows', async () => {
  const calls: Call[] = [];
  const result = await controlPlayer('Spotify.exe', 'pause', {
    platform: 'win32',
    execFileFn: fakeExec(calls, () => `ok\n${JSON.stringify([SPOTIFY])}`)
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].env?.[PLAYER_ID_ENV], 'Spotify.exe');
  assert.equal(calls[0].env?.[COMMAND_ENV], 'pause');
  assert.equal(result.ok, true);
  assert.equal(result.ok && result.value?.[0].app, 'Spotify');
});

test('control maps the Windows script outcomes to errors', async () => {
  const run = (answer: string) =>
    controlPlayer('Spotify.exe', 'next', {
      platform: 'win32',
      execFileFn: fakeExec([], () => answer)
    });
  const gone = await run('not_found');
  assert.equal(!gone.ok && gone.code, 'player_not_found');
  const refused = await run('failed\n[]');
  assert.equal(!refused.ok && refused.code, 'action_failed');
  const crashed = await controlPlayer('Spotify.exe', 'next', {
    platform: 'win32',
    execFileFn: fakeExec([], () => new Error('boom'))
  });
  assert.equal(!crashed.ok && crashed.code, 'action_failed');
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

test('the Windows list script reads the timeline and cover art and keeps both optional', () => {
  const spec = buildListCommand('win32');
  assert.ok(spec);
  const encoded = spec.args[spec.args.indexOf('-EncodedCommand') + 1];
  const script = Buffer.from(encoded, 'base64').toString('utf16le');
  for (const needle of ['GetTimelineProperties', 'Thumbnail.OpenReadAsync', 'DataReader']) {
    assert.ok(script.includes(needle), needle);
  }
  assert.match(script, /positionSec = \$pos/);
  assert.match(script, /durationSec = \$dur/);
  assert.match(script, /artwork = \$art/);
  // Each optional read sits in its own try so a player without them still lists.
  assert.ok((script.match(/\btry \{/g) ?? []).length >= 2);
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
    execFileFn: fakeExec([], () => JSON.stringify([row]))
  });
  assert.equal(result.ok, true);
  const first = result.ok ? result.value[0] : null;
  assert.equal(first?.positionSec, 42);
  assert.equal(first?.durationSec, 200);
  assert.equal(first?.artwork, 'data:image/jpeg;base64,AAAA');
});

const scriptOf = (spec: { args: string[] }): string => {
  const encoded = spec.args[spec.args.indexOf('-EncodedCommand') + 1];
  return Buffer.from(encoded, 'base64').toString('utf16le');
};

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
      'https://i.scdn.co/image/a'
    ].join('\t'),
    ['music', 'Music', 'Other', 'Artist', 'paused', '3', '180', ''].join('\t'),
    'not a row',
    ['rogue', 'Rogue', 'x', 'y', 'playing', '1', '2', ''].join('\t')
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

test('seek sends the position through the environment on Windows, not script text', () => {
  const spec = buildSeekCommand('win32', 'Spotify.exe', 30);
  assert.ok(spec);
  assert.equal(spec.file, 'powershell.exe');
  assert.equal(spec.env?.[PLAYER_ID_ENV], 'Spotify.exe');
  assert.equal(spec.env?.TAPBRIDGE_SEEK_SEC, '30');
  const script = scriptOf(spec);
  assert.ok(script.includes('TryChangePlaybackPositionAsync'));
  assert.ok(script.includes('$env:TAPBRIDGE_SEEK_SEC'));
  // The target is read from the environment, so it is not typed into the script.
  assert.equal(
    buildSeekCommand('win32', 'Spotify.exe', 4321)?.args.join(' ').includes('4321'),
    false
  );
  assert.equal(scriptOf(buildSeekCommand('win32', 'Spotify.exe', 4321)!).includes('4321'), false);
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
  assert.equal(buildSeekCommand('win32', 'x', -1), null);
  assert.equal(buildSeekCommand('win32', 'x', 1.5), null);
  assert.equal(buildSeekCommand('win32', '', 5), null);
  const result = await seekPlayer('x', 5, { platform: 'freebsd' });
  assert.equal(result.ok, false);
  assert.equal(!result.ok && result.code, 'unsupported_platform');
  const bad = await seekPlayer('x', -4, {
    platform: 'win32',
    execFileFn: fakeExec([], () => 'ok')
  });
  assert.equal(!bad.ok && bad.code, 'player_not_found');
});

test('a Windows seek returns the refreshed list and maps not_found', async () => {
  const calls: Call[] = [];
  const ok = await seekPlayer('Spotify.exe', 30, {
    platform: 'win32',
    execFileFn: fakeExec(calls, () => `ok\n${JSON.stringify([SPOTIFY])}`)
  });
  assert.equal(ok.ok && ok.value?.length, 1);
  assert.equal(calls.length, 1);
  const gone = await seekPlayer('Spotify.exe', 30, {
    platform: 'win32',
    execFileFn: fakeExec([], () => 'not_found')
  });
  assert.equal(!gone.ok && gone.code, 'player_not_found');
  const refused = await seekPlayer('Spotify.exe', 30, {
    platform: 'win32',
    execFileFn: fakeExec([], () => 'failed')
  });
  assert.equal(!refused.ok && refused.code, 'action_failed');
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
