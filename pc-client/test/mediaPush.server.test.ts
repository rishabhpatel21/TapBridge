import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import WebSocket from 'ws';
import { createTapBridgeServer } from '../src/index';
import type { MediaControl, MediaPlayer, MediaResult } from '../src/mediaSessions';
import { artworkIdOf } from '../src/mediaPush';
import type { ServerMessage } from '../src/types';

const COVER = 'data:image/png;base64,AAAA';

const player = (overrides: Partial<MediaPlayer> = {}): MediaPlayer => ({
  id: 'spotify',
  app: 'Spotify',
  title: 'Song',
  artist: 'Artist',
  album: 'Album',
  state: 'playing',
  positionSec: 5,
  durationSec: 200,
  artwork: COVER,
  ...overrides
});

const startServer = async (list: () => MediaResult<MediaPlayer[]>, mediaOn = true) => {
  const mediaControl: MediaControl = {
    list: async () => list(),
    control: async () => ({ ok: true, value: null }),
    seek: async () => ({ ok: true, value: null })
  };
  const server = createTapBridgeServer({
    config: {
      port: 0,
      insecureDevTransport: true,
      launchers: [],
      systemActions: { media: mediaOn }
    },
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => [],
    processLister: async () => [],
    mediaControl
  });
  await new Promise<void>((resolve) => {
    if (server.wss.address()) resolve();
    else server.wss.once('listening', () => resolve());
  });
  return server;
};

type Server = Awaited<ReturnType<typeof startServer>>;

const connect = async (server: Server, signIn: boolean) => {
  const addr = server.wss.address();
  assert.ok(addr && typeof addr === 'object');
  const ws = new WebSocket(`ws://127.0.0.1:${addr.port}`);
  const queue: ServerMessage[] = [];
  const waiters: Array<() => void> = [];
  ws.on('message', (raw) => {
    queue.push(JSON.parse(raw.toString()) as ServerMessage);
    waiters.splice(0).forEach((wake) => wake());
  });
  const next = async (accept: (m: ServerMessage) => boolean, timeoutMs = 2000) => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      while (queue.length > 0) {
        const m = queue.shift() as ServerMessage;
        if (accept(m)) return m;
      }
      if (Date.now() > deadline) throw new Error('timed out waiting for a message');
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
        setTimeout(resolve, 50);
      });
    }
  };
  await new Promise<void>((resolve) => ws.once('open', () => resolve()));
  const challenge = await next((m) => m.type === 'auth.challenge');
  const send = (payload: unknown) => ws.send(JSON.stringify(payload));
  if (signIn) {
    const { device, credential } = server.registry.createDevice({
      name: 'Phone',
      platform: 'android',
      deviceFingerprint: 'fp'
    });
    if (challenge.type !== 'auth.challenge') throw new Error('no challenge');
    const proof = crypto
      .createHmac('sha256', credential)
      .update(`${challenge.payload.nonce}|${device.deviceId}|${challenge.payload.spkiPin}`)
      .digest('hex');
    send({
      type: 'auth.response',
      payload: { deviceId: device.deviceId, nonce: challenge.payload.nonce, proof }
    });
    await next((m) => m.type === 'auth.success');
  }
  return { ws, send, next, queue };
};

const isPlayers = (m: ServerMessage) => m.type === 'media.players';
const playersOf = (m: ServerMessage): MediaPlayer[] =>
  m.type === 'media.players' ? m.payload.players : [];

test('a subscribed phone gets the list, then changes, with the cover only once', async (t) => {
  let current: MediaPlayer[] = [player()];
  const server = await startServer(() => ({ ok: true, value: current }));
  const phone = await connect(server, true);
  t.after(async () => {
    phone.ws.close();
    await server.close();
  });

  phone.send({ type: 'media.subscribe' });
  const first = await phone.next(isPlayers);
  assert.equal(playersOf(first)[0].artwork, COVER);
  assert.equal(playersOf(first)[0].artworkId, artworkIdOf(COVER));
  assert.equal(first.type === 'media.players' && first.payload.push, true);

  current = [player({ title: 'Next song' })];
  const second = await phone.next(isPlayers, 4000);
  assert.equal(playersOf(second)[0].title, 'Next song');
  assert.equal(playersOf(second)[0].artwork, '');
  assert.equal(playersOf(second)[0].artworkId, artworkIdOf(COVER));
});

test('polling still works for a phone that never subscribes, with the full cover each time', async (t) => {
  const server = await startServer(() => ({ ok: true, value: [player()] }));
  const phone = await connect(server, true);
  t.after(async () => {
    phone.ws.close();
    await server.close();
  });
  for (let i = 0; i < 2; i += 1) {
    phone.send({ type: 'media.list' });
    const reply = await phone.next(isPlayers);
    assert.equal(playersOf(reply)[0].artwork, COVER);
    assert.equal(playersOf(reply)[0].artworkId, undefined);
  }
});

test('a subscribed phone that polls does not get the cover repeated', async (t) => {
  const server = await startServer(() => ({ ok: true, value: [player()] }));
  const phone = await connect(server, true);
  t.after(async () => {
    phone.ws.close();
    await server.close();
  });
  phone.send({ type: 'media.subscribe' });
  await phone.next(isPlayers);
  phone.send({ type: 'media.list' });
  const reply = await phone.next(isPlayers);
  assert.equal(playersOf(reply)[0].artwork, '');
  assert.equal(playersOf(reply)[0].artworkId, artworkIdOf(COVER));
});

test('after unsubscribe no more pushes arrive', async (t) => {
  let current: MediaPlayer[] = [player()];
  const server = await startServer(() => ({ ok: true, value: current }));
  const phone = await connect(server, true);
  t.after(async () => {
    phone.ws.close();
    await server.close();
  });
  phone.send({ type: 'media.subscribe' });
  await phone.next(isPlayers);
  phone.send({ type: 'media.unsubscribe' });
  await new Promise((resolve) => setTimeout(resolve, 100));
  phone.queue.length = 0;
  current = [player({ title: 'Changed' })];
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(phone.queue.filter(isPlayers).length, 0);
});

test('subscribing is refused while the owner has media off', async (t) => {
  const server = await startServer(() => ({ ok: true, value: [player()] }), false);
  const phone = await connect(server, true);
  t.after(async () => {
    phone.ws.close();
    await server.close();
  });
  phone.send({ type: 'media.subscribe' });
  const answer = await phone.next((m) => m.type === 'error');
  assert.equal(answer.type === 'error' && answer.payload.code, 'action_disabled');
});

test('a phone that has not signed in cannot subscribe and gets nothing', async (t) => {
  const server = await startServer(() => ({ ok: true, value: [player()] }));
  const phone = await connect(server, false);
  t.after(async () => {
    phone.ws.close();
    await server.close();
  });
  phone.send({ type: 'media.subscribe' });
  const answer = await phone.next((m) => m.type === 'error');
  assert.equal(answer.type, 'error');
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(phone.queue.filter(isPlayers).length, 0);
});
