import test from 'node:test';
import assert from 'node:assert/strict';
import { createVolumeQueue, OBS_VOLUME_MAX_PER_SECOND } from '../src/obsVolumeQueue';

type Timer = { at: number; callback: () => void };

/** A clock and timer the test moves by hand. */
const makeClock = () => {
  const clock = { now: 1_000, timers: [] as Timer[] };
  const advance = async (ms: number) => {
    clock.now += ms;
    for (const timer of clock.timers.filter((entry) => entry.at <= clock.now)) {
      clock.timers.splice(clock.timers.indexOf(timer), 1);
      timer.callback();
    }
    await settle();
  };
  return {
    clock,
    advance,
    now: () => clock.now,
    setTimer: (callback: () => void, ms: number) => {
      const timer = { at: clock.now + ms, callback };
      clock.timers.push(timer);
      return timer;
    },
    clearTimer: (timer: unknown) => {
      clock.timers = clock.timers.filter((entry) => entry !== timer);
    }
  };
};

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

test('changes under the limit are all sent, in order', async () => {
  const sent: Array<[string, number]> = [];
  const time = makeClock();
  const queue = createVolumeQueue({
    ...time,
    send: async (input, db) => void sent.push([input, db])
  });
  queue.submit('Mic', -5);
  queue.submit('Music', -10);
  await settle();
  assert.deepEqual(sent, [
    ['Mic', -5],
    ['Music', -10]
  ]);
});

test('the 21st change inside a second waits and only the newest value is sent', async () => {
  const sent: number[] = [];
  const time = makeClock();
  const queue = createVolumeQueue({ ...time, send: async (_input, db) => void sent.push(db) });
  for (let i = 1; i <= OBS_VOLUME_MAX_PER_SECOND; i += 1) {
    queue.submit('Mic', -i);
    await settle();
  }
  assert.equal(sent.length, 20);
  for (let i = 21; i <= 30; i += 1) queue.submit('Mic', -i);
  await settle();
  assert.equal(sent.length, 20, 'the 21st is held back');
  await time.advance(999);
  assert.equal(sent.length, 20);
  await time.advance(2);
  assert.equal(sent.length, 21);
  assert.equal(sent[20], -30, 'only the newest of the waiting changes goes out');
  await time.advance(2_000);
  assert.equal(sent.length, 21);
  assert.equal(time.clock.timers.length, 0);
});

test('each input keeps its own newest value while waiting', async () => {
  const sent: Array<[string, number]> = [];
  const time = makeClock();
  const queue = createVolumeQueue({
    ...time,
    maxPerSecond: 1,
    send: async (input, db) => void sent.push([input, db])
  });
  queue.submit('Mic', -1);
  await settle();
  queue.submit('Mic', -2);
  queue.submit('Music', -3);
  queue.submit('Mic', -4);
  await time.advance(1_000);
  await time.advance(1_000);
  assert.deepEqual(sent, [
    ['Mic', -1],
    ['Music', -3],
    ['Mic', -4]
  ]);
});

test('a slow OBS never has two volume requests in flight, and waiting changes merge', async () => {
  const sent: number[] = [];
  let release: () => void = () => undefined;
  let concurrent = 0;
  let maxConcurrent = 0;
  const time = makeClock();
  const queue = createVolumeQueue({
    ...time,
    send: async (_input, db) => {
      concurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      sent.push(db);
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      concurrent -= 1;
    }
  });
  for (let i = 1; i <= 10; i += 1) queue.submit('Mic', -i);
  await settle();
  assert.deepEqual(sent, [-1]);
  release();
  await settle();
  assert.deepEqual(sent, [-1, -10]);
  release();
  await settle();
  assert.equal(maxConcurrent, 1);
});

test('a failing send does not stop the next one', async () => {
  const sent: number[] = [];
  const time = makeClock();
  const queue = createVolumeQueue({
    ...time,
    send: async (_input, db) => {
      sent.push(db);
      if (db === -1) throw new Error('boom');
    }
  });
  queue.submit('Mic', -1);
  await settle();
  queue.submit('Mic', -2);
  await settle();
  assert.deepEqual(sent, [-1, -2]);
});

test('dispose drops what waits, stops the timer and ignores later changes', async () => {
  const sent: number[] = [];
  const time = makeClock();
  const queue = createVolumeQueue({
    ...time,
    maxPerSecond: 1,
    send: async (_input, db) => void sent.push(db)
  });
  queue.submit('Mic', -1);
  await settle();
  queue.submit('Mic', -2);
  assert.equal(time.clock.timers.length, 1);
  queue.dispose();
  assert.equal(time.clock.timers.length, 0);
  queue.submit('Mic', -3);
  await time.advance(5_000);
  assert.deepEqual(sent, [-1]);
});

test('a hostile phone cannot grow the waiting list without bound', async () => {
  const sent: string[] = [];
  const time = makeClock();
  const queue = createVolumeQueue({
    ...time,
    maxPerSecond: 1,
    send: async (input) => void sent.push(input)
  });
  queue.submit('first', -1);
  await settle();
  for (let i = 0; i < 1_000; i += 1) queue.submit(`input ${i}`, -1);
  await time.advance(1_000);
  assert.equal(sent.length, 2);
  assert.equal(sent[1], 'input 900');
});
