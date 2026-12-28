import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_POSITION_DRIFT_SEC,
  artworkIdOf,
  createMediaPushHub,
  playersChanged,
  withArtworkIds,
  type SentArtwork
} from '../src/mediaPush';
import type { MediaPlayer, MediaResult } from '../src/mediaSessions';
import { parseClientMessage } from '../src/protocol';

const COVER_A = 'data:image/png;base64,AAAA';
const COVER_B = 'data:image/png;base64,BBBB';

const player = (overrides: Partial<MediaPlayer> = {}): MediaPlayer => ({
  id: 'spotify',
  app: 'Spotify',
  title: 'Song',
  artist: 'Artist',
  album: 'Album',
  state: 'playing',
  positionSec: 10,
  durationSec: 200,
  artwork: COVER_A,
  ...overrides
});

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

test('artworkIdOf is short, stable and empty for no cover', () => {
  assert.equal(artworkIdOf(''), '');
  assert.equal(artworkIdOf(COVER_A), artworkIdOf(COVER_A));
  assert.notEqual(artworkIdOf(COVER_A), artworkIdOf(COVER_B));
  assert.match(artworkIdOf(COVER_A), /^[0-9a-f]{16}$/);
});

test('playersChanged ignores normal playback progress', () => {
  const before = [player({ positionSec: 10 })];
  assert.equal(playersChanged(before, [player({ positionSec: 12 })], 2000), false);
  assert.equal(playersChanged(before, [player({ positionSec: 13 })], 2000), false);
});

test('playersChanged sees a seek, either way', () => {
  const before = [player({ positionSec: 10 })];
  assert.equal(playersChanged(before, [player({ positionSec: 90 })], 1000), true);
  assert.equal(playersChanged(before, [player({ positionSec: 1 })], 1000), true);
  const edge = 10 + 1 + MAX_POSITION_DRIFT_SEC + 1;
  assert.equal(playersChanged(before, [player({ positionSec: edge })], 1000), true);
});

test('a paused player does not drift, so any move is a change', () => {
  const before = [player({ state: 'paused', positionSec: 10 })];
  assert.equal(
    playersChanged(before, [player({ state: 'paused', positionSec: 10 })], 60_000),
    false
  );
  assert.equal(playersChanged(before, [player({ state: 'paused', positionSec: 20 })], 1000), true);
});

test('playersChanged sees track, state, cover, length and list changes', () => {
  const before = [player()];
  assert.equal(playersChanged(before, [player({ title: 'Other' })], 0), true);
  assert.equal(playersChanged(before, [player({ artist: 'Other' })], 0), true);
  assert.equal(playersChanged(before, [player({ album: 'Other' })], 0), true);
  assert.equal(playersChanged(before, [player({ state: 'paused' })], 0), true);
  assert.equal(playersChanged(before, [player({ artwork: COVER_B })], 0), true);
  assert.equal(playersChanged(before, [player({ durationSec: 201 })], 0), true);
  assert.equal(playersChanged(before, [], 0), true);
  assert.equal(playersChanged(before, [player(), player({ id: 'music' })], 0), true);
  assert.equal(playersChanged(null, [], 0), true);
  assert.equal(playersChanged([], [], 0), false);
});

test('an unknown position only matches another unknown position', () => {
  const unknown = [player({ positionSec: null })];
  assert.equal(playersChanged(unknown, [player({ positionSec: null })], 5000), false);
  assert.equal(playersChanged(unknown, [player({ positionSec: 3 })], 0), true);
  assert.equal(playersChanged([player()], [player({ positionSec: null })], 0), true);
});

test('withArtworkIds ships a cover once, then only its id', () => {
  const sent: SentArtwork = new Map();
  const first = withArtworkIds([player()], sent);
  assert.equal(first[0].artwork, COVER_A);
  assert.equal(first[0].artworkId, artworkIdOf(COVER_A));
  const second = withArtworkIds([player({ positionSec: 50 })], sent);
  assert.equal(second[0].artwork, '');
  assert.equal(second[0].artworkId, artworkIdOf(COVER_A));
  const third = withArtworkIds([player({ artwork: COVER_B })], sent);
  assert.equal(third[0].artwork, COVER_B);
  assert.equal(third[0].artworkId, artworkIdOf(COVER_B));
});

test('withArtworkIds sends a cover again after the player went away or lost it', () => {
  const sent: SentArtwork = new Map();
  withArtworkIds([player()], sent);
  withArtworkIds([], sent);
  assert.equal(sent.size, 0);
  assert.equal(withArtworkIds([player()], sent)[0].artwork, COVER_A);
  const none = withArtworkIds([player({ artwork: '' })], sent);
  assert.equal(none[0].artworkId, undefined);
  assert.equal(withArtworkIds([player()], sent)[0].artwork, COVER_A);
});

test('withArtworkIds does not change its input', () => {
  const input = [player()];
  withArtworkIds(input, new Map());
  assert.equal(input[0].artwork, COVER_A);
  assert.equal(input[0].artworkId, undefined);
});

type Harness = {
  hub: ReturnType<typeof createMediaPushHub<string>>;
  pushes: { socket: string; players: MediaPlayer[] }[];
  reads: () => number;
  set: (result: MediaResult<MediaPlayer[]> | Error) => void;
  enabled: { value: boolean };
};

const harness = (): Harness => {
  let current: MediaResult<MediaPlayer[]> | Error = { ok: true, value: [player()] };
  let reads = 0;
  const pushes: Harness['pushes'] = [];
  const enabled = { value: true };
  const hub = createMediaPushHub<string>({
    intervalMs: 5,
    isEnabled: () => enabled.value,
    list: async () => {
      reads += 1;
      if (current instanceof Error) throw current;
      return current;
    },
    send: (socket, players) => pushes.push({ socket, players })
  });
  return {
    hub,
    pushes,
    reads: () => reads,
    set: (result) => {
      current = result;
    },
    enabled
  };
};

test('a new subscriber gets the list at once, with the cover', async (t) => {
  const h = harness();
  t.after(() => h.hub.dispose());
  h.hub.subscribe('a');
  await wait(30);
  assert.equal(h.pushes.length, 1);
  assert.equal(h.pushes[0].socket, 'a');
  assert.equal(h.pushes[0].players[0].artwork, COVER_A);
});

test('nothing more is sent while nothing changes', async (t) => {
  const h = harness();
  t.after(() => h.hub.dispose());
  h.hub.subscribe('a');
  await wait(60);
  assert.equal(h.pushes.length, 1);
  assert.ok(h.reads() > 2, 'it keeps reading');
});

test('a change is pushed without the cover that the phone already holds', async (t) => {
  const h = harness();
  t.after(() => h.hub.dispose());
  h.hub.subscribe('a');
  await wait(30);
  h.set({ ok: true, value: [player({ title: 'Next song' })] });
  await wait(30);
  assert.equal(h.pushes.length, 2);
  assert.equal(h.pushes[1].players[0].title, 'Next song');
  assert.equal(h.pushes[1].players[0].artwork, '');
  assert.equal(h.pushes[1].players[0].artworkId, artworkIdOf(COVER_A));
});

test('a second phone joining gets the full list and the first is not bothered', async (t) => {
  const h = harness();
  t.after(() => h.hub.dispose());
  h.hub.subscribe('a');
  await wait(30);
  h.hub.subscribe('b');
  await wait(30);
  const toB = h.pushes.filter((push) => push.socket === 'b');
  assert.equal(toB.length, 1);
  assert.equal(toB[0].players[0].artwork, COVER_A);
  assert.equal(h.pushes.filter((push) => push.socket === 'a').length, 1);
});

test('subscribing again resends the cover', async (t) => {
  const h = harness();
  t.after(() => h.hub.dispose());
  h.hub.subscribe('a');
  await wait(30);
  h.hub.subscribe('a');
  await wait(30);
  assert.equal(h.pushes.length, 2);
  assert.equal(h.pushes[1].players[0].artwork, COVER_A);
});

test('unsubscribing stops the pushes and the reading', async (t) => {
  const h = harness();
  t.after(() => h.hub.dispose());
  h.hub.subscribe('a');
  await wait(30);
  h.hub.unsubscribe('a');
  assert.equal(h.hub.isSubscribed('a'), false);
  const reads = h.reads();
  h.set({ ok: true, value: [player({ title: 'Later' })] });
  await wait(40);
  assert.equal(h.pushes.length, 1);
  assert.ok(h.reads() - reads <= 1, 'at most the read already running');
});

test('a read that fails or throws is skipped quietly and later reads still work', async (t) => {
  const h = harness();
  t.after(() => h.hub.dispose());
  h.set({ ok: false, code: 'action_failed', message: 'x' });
  h.hub.subscribe('a');
  await wait(30);
  h.set(new Error('boom'));
  await wait(30);
  assert.equal(h.pushes.length, 0);
  h.set({ ok: true, value: [player()] });
  await wait(30);
  assert.equal(h.pushes.length, 1);
});

test('nothing is read or sent while the media switch is off', async (t) => {
  const h = harness();
  t.after(() => h.hub.dispose());
  h.enabled.value = false;
  h.hub.subscribe('a');
  await wait(40);
  assert.equal(h.reads(), 0);
  assert.equal(h.pushes.length, 0);
  h.enabled.value = true;
  await wait(30);
  assert.equal(h.pushes.length, 1);
});

test('offer tells the other phones about a change and skips the one that asked', async (t) => {
  const h = harness();
  t.after(() => h.hub.dispose());
  h.hub.subscribe('a');
  h.hub.subscribe('b');
  await wait(30);
  h.pushes.length = 0;
  h.hub.offer([player({ state: 'paused' })], 'a');
  assert.deepEqual(
    h.pushes.map((push) => push.socket),
    ['b']
  );
  assert.equal(h.pushes[0].players[0].state, 'paused');
});

test('prepareReply leaves a phone that is not subscribed with the full cover', () => {
  const h = harness();
  const reply = h.hub.prepareReply('nobody', [player()]);
  assert.equal(reply[0].artwork, COVER_A);
  assert.equal(reply[0].artworkId, undefined);
  h.hub.dispose();
});

test('prepareReply dedupes covers for a subscribed phone', async (t) => {
  const h = harness();
  t.after(() => h.hub.dispose());
  h.hub.subscribe('a');
  await wait(30);
  const reply = h.hub.prepareReply('a', [player()]);
  assert.equal(reply[0].artwork, '');
  assert.equal(reply[0].artworkId, artworkIdOf(COVER_A));
});

test('a send that throws does not stop the other phones or the poll', async (t) => {
  const pushes: string[] = [];
  const hub = createMediaPushHub<string>({
    intervalMs: 5,
    isEnabled: () => true,
    list: async () => ({ ok: true, value: [player()] }),
    send: (socket) => {
      if (socket === 'bad') throw new Error('closed');
      pushes.push(socket);
    }
  });
  t.after(() => hub.dispose());
  hub.subscribe('bad');
  hub.subscribe('good');
  await wait(40);
  assert.deepEqual(pushes, ['good']);
});

test('after dispose nothing is pushed', async () => {
  const h = harness();
  h.hub.subscribe('a');
  h.hub.dispose();
  await wait(30);
  assert.ok(h.pushes.length <= 1);
  const count = h.pushes.length;
  h.set({ ok: true, value: [player({ title: 'After' })] });
  await wait(30);
  assert.equal(h.pushes.length, count);
});

test('the protocol accepts media.subscribe and media.unsubscribe and nothing else on them', () => {
  assert.deepEqual(parseClientMessage({ type: 'media.subscribe' }), {
    ok: true,
    message: { type: 'media.subscribe' }
  });
  assert.deepEqual(parseClientMessage({ type: 'media.unsubscribe', payload: { x: 1 } }), {
    ok: true,
    message: { type: 'media.unsubscribe' }
  });
});
