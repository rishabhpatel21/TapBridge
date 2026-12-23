import test from 'node:test';
import assert from 'node:assert/strict';
import { LineHelperError, createLineHelper, toAsciiJson } from '../src/powershellLineHelper';
import { fakeChild } from './helpers/fakeChild';

const COMMAND = { file: 'powershell.exe', args: ['-NoProfile'], env: { TAPBRIDGE_TEST: '1' } };
const tick = () => new Promise((resolve) => setImmediate(resolve));

const make = (overrides: { answerTimeoutMs?: number; readyTimeoutMs?: number } = {}) => {
  const fake = fakeChild();
  const helper = createLineHelper({
    command: COMMAND,
    answerTimeoutMs: 1_000,
    maxLineBytes: 200,
    spawnFn: () => fake.child as never,
    ...overrides
  });
  return { fake, helper };
};

test('non-ASCII text is written as \\u escapes that still parse back to the same text', () => {
  const text = 'caf\u00e9 \u0928\u092e\u0938\u094d\u0924\u0947 \ud83c\udfb5 "q" \\ \n';
  const line = toAsciiJson({ playerId: text });
  assert.match(line, /^[\x20-\x7e]+$/, 'pure printable ASCII');
  assert.deepEqual(JSON.parse(line), { playerId: text });
});

test('a request line is ASCII JSON with an id, and the answer with that id resolves it', async () => {
  const { fake, helper } = make();
  fake.stdout.write('{"ready":true}\n');
  await helper.ready();
  const answer = helper.request({ cmd: 'list', note: '\u00e9' });
  await tick();
  const sent = JSON.parse(fake.written.join('').trim());
  assert.equal(sent.cmd, 'list');
  assert.match(fake.written.join(''), /^[\x20-\x7e\n]+$/);
  fake.stdout.write(`{"id":${sent.id},"ok":true}\n`);
  assert.deepEqual(await answer, { id: sent.id, ok: true });
  helper.close();
});

test('requests run one at a time, in order', async () => {
  const { fake, helper } = make();
  fake.stdout.write('{"ready":true}\n');
  await helper.ready();
  const first = helper.request({ n: 1 });
  const second = helper.request({ n: 2 });
  await tick();
  assert.equal(fake.written.join('').trim().split('\n').length, 1, 'second waits');
  const firstId = JSON.parse(fake.written[0]).id;
  fake.stdout.write(`{"id":${firstId}}\n`);
  await first;
  await tick();
  const lines = fake.written.join('').trim().split('\n');
  assert.equal(lines.length, 2);
  fake.stdout.write(`{"id":${JSON.parse(lines[1]).id}}\n`);
  await second;
  helper.close();
});

test('an answer that comes in two chunks, and lines for no one, are handled', async () => {
  const { fake, helper } = make();
  fake.stdout.write('not json\n{"id":999}\n{"ready":true}\n');
  await helper.ready();
  const answer = helper.request({});
  await tick();
  const id = JSON.parse(fake.written[0]).id;
  fake.stdout.write(`{"id":${id},`);
  fake.stdout.write('"x":1}\n');
  assert.equal((await answer).x, 1);
  helper.close();
});

test('a request that was written and not answered fails as sent, and the helper is killed', async () => {
  const { fake, helper } = make({ answerTimeoutMs: 20 });
  fake.stdout.write('{"ready":true}\n');
  await helper.ready();
  await assert.rejects(helper.request({}), (error) => {
    assert.ok(error instanceof LineHelperError);
    assert.equal(error.sent, true);
    return true;
  });
  assert.equal(fake.child.killed, true);
  assert.equal(helper.alive(), false);
});

test('a request on an ended helper fails as not sent', async () => {
  const { fake, helper } = make();
  fake.stdout.write('{"ready":true}\n');
  await helper.ready();
  fake.child.emit('exit');
  await assert.rejects(helper.request({}), (error) => {
    assert.equal((error as LineHelperError).sent, false);
    return true;
  });
});

test('a crash with a request waiting rejects it as sent, a queued one as not sent', async () => {
  const { fake, helper } = make();
  fake.stdout.write('{"ready":true}\n');
  await helper.ready();
  const first = helper.request({ n: 1 });
  const second = helper.request({ n: 2 });
  const results = Promise.allSettled([first, second]);
  await tick();
  fake.child.emit('exit');
  const [a, b] = await results;
  assert.equal(a.status, 'rejected');
  assert.equal((a as PromiseRejectedResult).reason.sent, true);
  assert.equal(b.status, 'rejected');
  assert.equal((b as PromiseRejectedResult).reason.sent, false);
  assert.equal(fake.written.length, 1, 'the queued request was never written');
});

test('a line longer than the limit kills the helper', async () => {
  const { fake, helper } = make();
  fake.stdout.write('{"ready":true}\n');
  await helper.ready();
  const answer = helper.request({});
  await tick();
  fake.stdout.write('x'.repeat(300));
  await assert.rejects(answer, /too large/);
  assert.equal(helper.alive(), false);
});

test('ready() fails when the helper never prints its ready line in time', async () => {
  const { fake, helper } = make({ readyTimeoutMs: 20 });
  await assert.rejects(helper.ready(), (error) => {
    assert.equal((error as LineHelperError).sent, false);
    return true;
  });
  assert.equal(fake.child.killed, true);
});

test('a failed write ends the helper', async () => {
  const { fake, helper } = make();
  fake.stdout.write('{"ready":true}\n');
  await helper.ready();
  const answer = helper.request({});
  await tick();
  fake.stdin.emit('error', new Error('EPIPE'));
  await assert.rejects(answer, /input closed/);
});

test('the helper starts with the given command and environment', () => {
  let seen: { file: string; args: string[]; env: NodeJS.ProcessEnv } | null = null;
  const fake = fakeChild();
  createLineHelper({
    command: COMMAND,
    answerTimeoutMs: 10,
    maxLineBytes: 10,
    spawnFn: (file, args, options) => {
      seen = { file, args, env: options.env };
      return fake.child as never;
    }
  }).close();
  assert.equal(seen!.file, 'powershell.exe');
  assert.deepEqual(seen!.args, ['-NoProfile']);
  assert.equal(seen!.env.TAPBRIDGE_TEST, '1');
});
