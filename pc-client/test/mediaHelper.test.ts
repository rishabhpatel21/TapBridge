import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MEDIA_HELPER_SCRIPT,
  buildMediaHelperCommand,
  createMediaHelper,
  type MediaHelper,
  type MediaHelperDeps
} from '../src/mediaHelper';
import { createMediaControl } from '../src/mediaSessions';
import { createTapBridgeServer } from '../src/index';
import { fakeChild, type FakeChild } from './helpers/fakeChild';

type Request = Record<string, unknown> & { id: number };
type Handler = (request: Request, fake: FakeChild, spawnIndex: number) => void;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Spawns fake helpers that print their ready line and hand every request line to `handler`. */
const harness = (handler: Handler, deps: MediaHelperDeps = {}, readyFor = () => true) => {
  const spawned: FakeChild[] = [];
  const requests: Request[] = [];
  const spawnFn = (() => {
    const fake = fakeChild();
    const index = spawned.push(fake) - 1;
    fake.stdin.on('data', (chunk) => {
      for (const line of String(chunk).split('\n').filter(Boolean)) {
        const request = JSON.parse(line) as Request;
        requests.push(request);
        handler(request, fake, index);
      }
    });
    if (readyFor()) setImmediate(() => fake.stdout.write('{"ready":true}\n'));
    return fake.child as never;
  }) as MediaHelperDeps['spawnFn'];
  const helper = createMediaHelper({
    spawnFn,
    idleMs: 5_000,
    callTimeoutMs: 1_000,
    ...deps
  });
  return { helper, spawned, requests };
};

const answer = (fake: FakeChild, request: Request, body: Record<string, unknown>) =>
  fake.stdout.write(`${JSON.stringify({ id: request.id, ...body })}\n`);

const echo: Handler = (request, fake) => {
  if (request.cmd === 'list') answer(fake, request, { status: 'ok', players: [{ id: 'a' }] });
  else answer(fake, request, { status: 'ok', players: [{ id: 'a' }] });
};
const crash: Handler = (_request, fake) => {
  setImmediate(() => fake.child.emit('exit'));
};

// ------------------------------------------------------------------------- the fixed script

test('the script is fixed: the client only supplies data read with ConvertFrom-Json', () => {
  const command = buildMediaHelperCommand();
  assert.equal(command.file, 'powershell.exe');
  assert.deepEqual(command.env, {});
  assert.deepEqual(command, buildMediaHelperCommand());
  const encoded = command.args[command.args.indexOf('-EncodedCommand') + 1];
  assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), MEDIA_HELPER_SCRIPT);
  assert.ok(MEDIA_HELPER_SCRIPT.includes('ConvertFrom-Json -InputObject $line'));
  assert.ok(MEDIA_HELPER_SCRIPT.includes('-ceq $wanted'));
  for (const verb of ['play_pause', 'play', 'pause', 'next', 'previous']) {
    assert.ok(MEDIA_HELPER_SCRIPT.includes(`'${verb}' {`), verb);
  }
  // No code is built from a request: nothing is evaluated from text.
  assert.doesNotMatch(MEDIA_HELPER_SCRIPT, /Invoke-Expression|\biex\b|\[scriptblock\]::Create/i);
  assert.doesNotMatch(MEDIA_HELPER_SCRIPT, /\$env:/);
});

test('settling compares one value per command and ignores unfinished states', () => {
  assert.match(
    MEDIA_HELPER_SCRIPT,
    /\$mode = if \(\$command -eq 'next' -or \$command -eq 'previous'\) \{ 'title' \} else \{ 'state' \}/
  );
  assert.ok(MEDIA_HELPER_SCRIPT.includes("Wait-Settled $target $before 'position'"));
  assert.ok(MEDIA_HELPER_SCRIPT.includes("$key -eq 'Changing' -or $key -eq 'Opened'"));
  assert.ok(
    MEDIA_HELPER_SCRIPT.includes('if ($null -eq $key -or $key -eq $before) { return $false }')
  );
});

test('the script bounds every wait and writes UTF-8 without a byte order mark', () => {
  assert.match(MEDIA_HELPER_SCRIPT, /\$task\.Wait\(\$limitMs\)/);
  assert.doesNotMatch(MEDIA_HELPER_SCRIPT, /\.Wait\(-1\)/);
  assert.match(MEDIA_HELPER_SCRIPT, /\$limitMs = 2000/);
  assert.ok(MEDIA_HELPER_SCRIPT.includes('UTF8Encoding($false)'));
  // The settle check is every 30 ms, then 60 ms more, and never beyond 300 ms.
  assert.match(MEDIA_HELPER_SCRIPT, /Min\(30, \$left\)/);
  assert.match(MEDIA_HELPER_SCRIPT, /\[math\]::Min\(60, 300 - /);
  assert.match(MEDIA_HELPER_SCRIPT, /ElapsedMilliseconds -lt 300/);
  // One player that fails is skipped, a cover that fails is empty.
  assert.match(MEDIA_HELPER_SCRIPT, /catch \{ \$art = '' \}/);
  assert.match(MEDIA_HELPER_SCRIPT, /\} catch \{ \}\n {2}\}\n {2},\$rows\.ToArray\(\)/);
});

// ------------------------------------------------------------------------- requests and answers

test('nothing starts until the first call, then one helper serves every call', async () => {
  const { helper, spawned, requests } = harness(echo);
  assert.equal(spawned.length, 0);
  assert.deepEqual(await helper.list(), [{ id: 'a' }]);
  await helper.list();
  await helper.control('p', 'next');
  assert.equal(spawned.length, 1);
  assert.equal(requests.length, 3);
  helper.dispose();
});

test('requests carry only fixed keys, in the shape the script reads', async () => {
  const { helper, requests } = harness(echo);
  await helper.list();
  await helper.control('Spotify.exe', 'play_pause');
  await helper.seek('Spotify.exe', 42);
  assert.deepEqual(
    requests.map(({ id, ...rest }) => (typeof id === 'number' ? rest : null)),
    [
      { cmd: 'list' },
      { cmd: 'control', playerId: 'Spotify.exe', command: 'play_pause' },
      { cmd: 'seek', playerId: 'Spotify.exe', seconds: 42 }
    ]
  );
  helper.dispose();
});

test('ok, not_found and failed answers are mapped, with the refreshed rows on ok', async () => {
  const statuses = ['ok', 'not_found', 'failed', 'surprise'];
  let n = 0;
  const { helper } = harness((request, fake) =>
    answer(fake, request, { status: statuses[n++], players: [{ id: 'row' }] })
  );
  assert.deepEqual(await helper.control('p', 'pause'), { status: 'ok', rows: [{ id: 'row' }] });
  assert.equal((await helper.control('p', 'pause')).status, 'not_found');
  assert.equal((await helper.seek('p', 3)).status, 'failed');
  assert.equal((await helper.control('p', 'pause')).status, 'failed', 'unknown status is failed');
  helper.dispose();
});

test('a control with no refreshed list gives null rows; a list with null rows is empty', async () => {
  const { helper } = harness((request, fake) => answer(fake, request, { status: 'ok' }));
  assert.deepEqual(await helper.control('p', 'next'), { status: 'ok', rows: null });
  assert.deepEqual(await helper.list(), []);
  helper.dispose();
});

test('a list the script reports as failed throws, is not repeated and ends that helper', async () => {
  let failing = true;
  const { helper, spawned, requests } = harness((request, fake) =>
    answer(fake, request, failing ? { status: 'failed' } : { status: 'ok', players: [] })
  );
  await assert.rejects(helper.list(), /could not list/);
  assert.equal(spawned.length, 1);
  assert.equal(requests.length, 1, 'not repeated');
  assert.equal(
    spawned[0].child.killed,
    true,
    'the helper is stopped so the next call starts fresh'
  );
  failing = false;
  assert.deepEqual(await helper.list(), []);
  assert.equal(spawned.length, 2, 'the next call started a new helper');
  helper.dispose();
});

test('a control the script reports as failed keeps the helper, only a failed list ends it', async () => {
  const { helper, spawned } = harness((request, fake) =>
    answer(fake, request, { status: 'failed' })
  );
  assert.equal((await helper.control('p', 'next')).status, 'failed');
  assert.equal(spawned[0].child.killed, false);
  helper.dispose();
});

test('a hostile player id arrives as JSON data on one ASCII line, never as script text', async () => {
  const hostile = [
    `x'; Remove-Item C:\\ -Recurse; '`,
    '$(Get-Process | Stop-Process)',
    '"; calc; "',
    'line one\nline two\r\nline three',
    '`$(whoami)`',
    'caf\u00e9 \u0928\u092e\u0938\u094d\u0924\u0947 \ud83c\udfb5',
    '\u2028\u2029 end'
  ];
  const { helper, spawned } = harness(echo);
  for (const id of hostile) {
    await helper.control(id, 'next');
    await helper.seek(id, 5);
  }
  const lines = spawned[0].written.join('').split('\n').filter(Boolean);
  assert.equal(lines.length, hostile.length * 2, 'one line per request, none split by a newline');
  lines.forEach((line, index) => {
    assert.match(line, /^[\x20-\x7e]+$/, 'pure ASCII');
    assert.equal(JSON.parse(line).playerId, hostile[Math.floor(index / 2)]);
  });
  // The command line of the helper never held any of it.
  const command = buildMediaHelperCommand();
  for (const id of hostile) {
    assert.equal(command.args.join(' ').includes(id), false);
    assert.equal(MEDIA_HELPER_SCRIPT.includes(id), false);
  }
  helper.dispose();
});

test('output past the size limit ends the helper and the list is repeated once', async () => {
  const { helper, spawned } = harness(
    (request, fake) => {
      if (fake === spawned[0]) fake.stdout.write('x'.repeat(5_000));
      else answer(fake, request, { status: 'ok', players: [] });
    },
    { maxLineBytes: 1_000 }
  );
  assert.deepEqual(await helper.list(), []);
  assert.equal(spawned.length, 2);
  assert.equal(spawned[0].child.killed, true);
  helper.dispose();
});

// ------------------------------------------------------------------------- crashes and timeouts

test('a crash during a control rejects it, it is not sent again, the next call starts a new helper', async () => {
  const { helper, spawned, requests } = harness((request, fake, index) =>
    index === 0 ? crash(request, fake, index) : echo(request, fake, index)
  );
  await assert.rejects(helper.control('p', 'play_pause'), /ended/);
  assert.equal(requests.filter((r) => r.cmd === 'control').length, 1, 'sent exactly once');
  assert.equal(spawned.length, 1, 'not retried on a new helper');
  assert.equal((await helper.control('p', 'play_pause')).status, 'ok');
  assert.equal(spawned.length, 2, 'the next call started a new helper');
  assert.equal(requests.filter((r) => r.cmd === 'control').length, 2);
  helper.dispose();
});

test('a seek is not repeated after a crash or a timeout either', async () => {
  const { helper, requests } = harness(() => undefined, { callTimeoutMs: 40 });
  await assert.rejects(helper.seek('p', 10), /did not answer/);
  assert.equal(requests.length, 1);
  const crashing = harness(crash);
  await assert.rejects(crashing.helper.seek('p', 10));
  assert.equal(crashing.requests.length, 1);
});

test('a control that timed out is not sent again, and a later call gets a fresh helper', async () => {
  const { helper, spawned, requests } = harness(
    (request, fake, index) => {
      if (index > 0) echo(request, fake, index);
    },
    { callTimeoutMs: 40 }
  );
  await assert.rejects(helper.control('p', 'next'), /did not answer/);
  assert.equal(spawned[0].child.killed, true);
  assert.equal(requests.length, 1);
  assert.equal((await helper.control('p', 'next')).status, 'ok');
  assert.equal(spawned.length, 2);
  helper.dispose();
});

test('a list is repeated once after a crash, and gives up after the second', async () => {
  const flaky = harness((request, fake, index) =>
    index === 0 ? crash(request, fake, index) : echo(request, fake, index)
  );
  assert.deepEqual(await flaky.helper.list(), [{ id: 'a' }]);
  assert.equal(flaky.spawned.length, 2);
  flaky.helper.dispose();

  const broken = harness(crash);
  await assert.rejects(broken.helper.list(), /ended/);
  assert.equal(broken.spawned.length, 2, 'one retry, no more');
});

test('a list is repeated once after a timeout', async () => {
  const { helper, spawned } = harness(
    (request, fake, index) => {
      if (index > 0) echo(request, fake, index);
    },
    { callTimeoutMs: 40 }
  );
  assert.deepEqual(await helper.list(), [{ id: 'a' }]);
  assert.equal(spawned.length, 2);
  helper.dispose();
});

test('a control that never reached a helper is tried once more on a new one', async () => {
  let starts = 0;
  const { helper, spawned, requests } = harness(echo, {}, () => ++starts > 1);
  // The first helper never becomes ready and ends before anything is written to it.
  setImmediate(() => spawned[0].child.emit('exit'));
  assert.equal((await helper.control('p', 'next')).status, 'ok');
  assert.equal(spawned.length, 2);
  assert.equal(requests.filter((r) => r.cmd === 'control').length, 1);
  helper.dispose();
});

test('a helper that never becomes ready fails the call instead of hanging', async () => {
  const { helper, spawned } = harness(echo, { callTimeoutMs: 30 }, () => false);
  await assert.rejects(helper.control('p', 'next'), /ready|ended/);
  assert.equal(spawned.length, 2, 'the unsent control was tried once on a new helper');
  assert.ok(spawned.every((s) => s.child.killed));
});

// ------------------------------------------------------------------------- lifecycle

test('the helper ends after the idle time and the next call starts another', async () => {
  const { helper, spawned } = harness(echo, { idleMs: 40 });
  await helper.list();
  assert.equal(spawned[0].child.killed, false);
  await wait(120);
  assert.equal(spawned[0].child.killed, true);
  await helper.list();
  assert.equal(spawned.length, 2);
  helper.dispose();
});

test('a steady stream of calls keeps the helper alive', async () => {
  const { helper, spawned } = harness(echo, { idleMs: 80 });
  for (let i = 0; i < 5; i++) {
    await helper.list();
    await wait(30);
  }
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].child.killed, false);
  helper.dispose();
});

test('dispose ends the helper and later calls are refused without starting one', async () => {
  const { helper, spawned } = harness(echo);
  await helper.list();
  helper.dispose();
  helper.dispose();
  assert.equal(spawned[0].child.killed, true);
  await assert.rejects(helper.list(), /closed/);
  await assert.rejects(helper.control('p', 'next'), /closed/);
  assert.equal(spawned.length, 1);
});

test('dispose before any call is harmless and starts nothing', async () => {
  const { helper, spawned } = harness(echo);
  helper.dispose();
  assert.equal(spawned.length, 0);
});

test('a call that is waiting when the helper is disposed is rejected, not repeated', async () => {
  const { helper, spawned } = harness(() => undefined);
  const pending = helper.control('p', 'next');
  await wait(20);
  helper.dispose();
  await assert.rejects(pending);
  assert.equal(spawned.length, 1);
});

test('a media control disposes only the Windows helper it created itself', async () => {
  let disposed = 0;
  const supplied: MediaHelper = {
    list: async () => [],
    control: async () => ({ status: 'ok', rows: null }),
    seek: async () => ({ status: 'ok', rows: null }),
    dispose: () => {
      disposed += 1;
    }
  };
  const borrowed = createMediaControl({ platform: 'win32', windowsHelper: supplied });
  assert.deepEqual(await borrowed.list(), { ok: true, value: [] });
  borrowed.dispose?.();
  assert.equal(disposed, 0, 'the caller owns a helper it passed in');
  // Nothing was ever started for these, so disposing them is safe and does nothing.
  const own = createMediaControl({ platform: 'win32' });
  own.dispose?.();
  own.dispose?.();
  createMediaControl({ platform: 'linux' }).dispose?.();
});

test('closing the server ends the media helper', async () => {
  let disposed = 0;
  const server = createTapBridgeServer({
    config: { port: 0, insecureDevTransport: true, launchers: [] },
    host: '127.0.0.1',
    port: 0,
    ephemeralSecrets: true,
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => [],
    mediaControl: {
      list: async () => ({ ok: true, value: [] }),
      control: async () => ({ ok: true, value: null }),
      seek: async () => ({ ok: true, value: null }),
      dispose: () => {
        disposed += 1;
      }
    }
  });
  await new Promise<void>((resolve) => {
    if (server.wss.address()) resolve();
    else server.wss.once('listening', () => resolve());
  });
  await server.close();
  assert.equal(disposed, 1);
});
