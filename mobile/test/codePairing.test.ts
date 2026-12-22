import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  computeCodeProof,
  formatCodeInput,
  normalizePairingCode,
  parsePcAddress,
  pcAddressFromLastNumber,
  privateSubnetPrefix
} from '../src/services/codePairing';
import { probeServerPin } from '../src/services/certificateProbe';
import { pbkdf2Sha256Block, bytesToHex, utf8Bytes } from '../src/services/cryptoHmac';

test('PBKDF2 matches Node for short and long inputs', () => {
  for (const [password, saltHex, iterations] of [
    ['K7M39QXP', '00112233445566778899aabbccddeeff', 1],
    ['K7M39QXP', '00112233445566778899aabbccddeeff', 25],
    ['p'.repeat(100), 'aa', 3]
  ] as const) {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = crypto.pbkdf2Sync(password, salt, iterations, 32, 'sha256').toString('hex');
    assert.equal(bytesToHex(pbkdf2Sha256Block(utf8Bytes(password), salt, iterations)), expected);
  }
});

test('the proof equals what the PC computes', () => {
  const input = {
    code: 'K7M39QXP',
    saltHex: '00112233445566778899aabbccddeeff',
    iterations: 50,
    spkiPin: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    sessionId: 'session-1',
    deviceFingerprint: 'device-1'
  };
  const key = crypto.pbkdf2Sync(input.code, Buffer.from(input.saltHex, 'hex'), 50, 32, 'sha256');
  const expected = crypto
    .createHmac('sha256', key)
    .update(
      ['tapbridge-code-v1', input.spkiPin, input.sessionId, input.deviceFingerprint].join('|')
    )
    .digest('hex');
  assert.equal(computeCodeProof(input), expected);
});

test('hostile or malformed proof parameters are refused', () => {
  const base = {
    code: 'K7M39QXP',
    saltHex: 'aabb',
    iterations: 10,
    spkiPin: 'p',
    sessionId: 's',
    deviceFingerprint: 'd'
  };
  assert.notEqual(computeCodeProof(base), null);
  assert.equal(computeCodeProof({ ...base, iterations: 1_000_000_000 }), null);
  assert.equal(computeCodeProof({ ...base, iterations: 0 }), null);
  assert.equal(computeCodeProof({ ...base, saltHex: 'xyz' }), null);
  assert.equal(computeCodeProof({ ...base, saltHex: '' }), null);
});

test('codes normalise and format while typing', () => {
  assert.equal(normalizePairingCode('k7m3 9qxp'), 'K7M39QXP');
  assert.equal(normalizePairingCode('K7M3-9QX'), null);
  assert.equal(normalizePairingCode('K7M3-9QX0'), null);
  assert.equal(formatCodeInput('k7m39'), 'K7M3-9');
  assert.equal(formatCodeInput('k7m3'), 'K7M3');
  assert.equal(formatCodeInput('K7M3-9QXP-extra'), 'K7M3-9QXP');
  assert.equal(formatCodeInput('0o1il'), '');
});

test('PC addresses accept an IPv4 address with an optional port', () => {
  assert.deepEqual(parsePcAddress('192.168.1.20'), { host: '192.168.1.20', port: 5050 });
  assert.deepEqual(parsePcAddress(' 10.0.0.5:6000 '), { host: '10.0.0.5', port: 6000 });
  for (const bad of ['', 'pc.local', '300.1.1.1', '1.2.3', '1.2.3.4:0', '1.2.3.4:70000']) {
    assert.equal(parsePcAddress(bad), null, bad);
  }
});

test('the start of the PC address comes from a private phone address only', () => {
  assert.equal(privateSubnetPrefix('192.168.1.34'), '192.168.1.');
  assert.equal(privateSubnetPrefix('10.20.30.40'), '10.20.30.');
  assert.equal(privateSubnetPrefix('172.31.0.9'), '172.31.0.');
  for (const other of [
    '0.0.0.0',
    '100.72.1.5',
    '172.32.0.9',
    '8.8.8.8',
    '169.254.3.3',
    'fe80::1'
  ]) {
    assert.equal(privateSubnetPrefix(other), null, other);
  }
});

test('the last number joins the prefix and rejects anything else', () => {
  assert.deepEqual(pcAddressFromLastNumber('192.168.1.', ' 20 '), {
    host: '192.168.1.20',
    port: 5050
  });
  for (const bad of ['', '256', '1.2', '20:6000', '-1', 'ab', '1234']) {
    assert.equal(pcAddressFromLastNumber('192.168.1.', bad), null, bad);
  }
});

type ProbeListener = (event: { probeId: string; spkiPin?: string; message?: string }) => void;

const fakeProbeModule = (reply: (probeId: string) => Parameters<ProbeListener>[0]) => {
  let listener: ProbeListener | null = null;
  let removed = false;
  const module = {
    probeCertificate: (probeId: string) => {
      queueMicrotask(() => listener?.(reply(probeId)));
    },
    addListener: (_name: string, fn: ProbeListener) => {
      listener = fn;
      return {
        remove: () => {
          removed = true;
        }
      };
    }
  };
  return { module: module as never, wasRemoved: () => removed };
};

test('the certificate probe returns a valid pin and rejects anything else', async () => {
  const pin = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
  const good = fakeProbeModule((probeId) => ({ probeId, spkiPin: pin }));
  assert.deepEqual(await probeServerPin('10.0.0.2', 5050, 100, good.module), {
    ok: true,
    spkiPin: pin
  });
  assert.equal(good.wasRemoved(), true);

  const junk = fakeProbeModule((probeId) => ({ probeId, spkiPin: 'not-a-pin' }));
  assert.equal((await probeServerPin('10.0.0.2', 5050, 100, junk.module)).ok, false);

  const failed = fakeProbeModule((probeId) => ({ probeId, message: 'refused' }));
  const result = await probeServerPin('10.0.0.2', 5050, 100, failed.module);
  assert.deepEqual(result, { ok: false, message: 'refused' });

  const none = await probeServerPin('10.0.0.2', 5050, 100, null);
  assert.equal(none.ok, false);
});
