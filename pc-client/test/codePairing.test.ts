import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SecureSecretStore } from '../src/secureStore';
import { DeviceRegistry } from '../src/deviceRegistry';
import { PairingManager, PROTOCOL_VERSION } from '../src/pairingManager';
import {
  CODE_ALPHABET,
  CODE_KDF_ITERATIONS,
  CODE_LENGTH,
  computeCodeProof,
  formatPairingCode,
  generatePairingCode,
  normalizePairingCode
} from '../src/codePairing';
import { parseClientMessage } from '../src/protocol';

const PIN = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
const OTHER_PIN = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=';
const DEVICE = 'device-fingerprint-1';

const withManager = (run: (pm: PairingManager) => void | Promise<void>) => async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-code-'));
  try {
    const store = new SecureSecretStore({ dataDir: dir, ephemeral: true });
    const registry = new DeviceRegistry({ dataDir: dir, secretStore: store, ephemeral: true });
    await run(new PairingManager({ registry }));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

const start = (pm: PairingManager, ttlMs = 30_000) =>
  pm.startSession({
    ip: '127.0.0.1',
    port: 5050,
    tls: true,
    pcId: 'pc_test',
    pcName: 'TestPC',
    certFingerprint: 'AA:BB',
    spkiPin: PIN,
    ttlMs
  });

const proofFor = (pm: PairingManager, code: string, pin = PIN, device = DEVICE): string => {
  const params = pm.getCodeParams()!;
  return computeCodeProof({
    code,
    saltHex: params.salt,
    iterations: params.iterations,
    spkiPin: pin,
    sessionId: params.sessionId,
    deviceFingerprint: device
  });
};

const request = (pm: PairingManager, proof: string, device = DEVICE) =>
  pm.submitCodeRequest({
    sessionId: pm.getCodeParams()!.sessionId,
    proof,
    protocolVersion: PROTOCOL_VERSION,
    deviceName: 'Phone',
    devicePlatform: 'android',
    deviceFingerprint: device
  });

test('generated codes use only readable characters and normalise from typed input', () => {
  for (let i = 0; i < 200; i += 1) {
    const code = generatePairingCode();
    assert.equal(code.length, CODE_LENGTH);
    for (const char of code) assert.ok(CODE_ALPHABET.includes(char));
    assert.equal(normalizePairingCode(formatPairingCode(code).toLowerCase()), code);
  }
  assert.equal(normalizePairingCode('K7M3 9QXP'), 'K7M39QXP');
  assert.equal(normalizePairingCode('K7M3-9QX'), null);
  assert.equal(normalizePairingCode('K7M3-9QXO'), null);
  assert.equal(normalizePairingCode(''), null);
});

test(
  'the right code moves the session to pending approval and is single use',
  withManager((pm) => {
    const status = start(pm);
    assert.match(status.pairingCode ?? '', /^[A-Z0-9]{8}$/);
    const code = status.pairingCode!;

    const ok = request(pm, proofFor(pm, code));
    assert.equal(ok.ok, true);
    assert.equal(pm.getStatus().state, 'pending_approval');
    assert.equal(pm.getStatus().pairingCode, undefined, 'code is hidden once used');
    assert.equal(pm.getCodeParams(), null);

    const again = pm.submitCodeRequest({
      sessionId: status.sessionId!,
      proof: 'a'.repeat(64),
      protocolVersion: PROTOCOL_VERSION,
      deviceName: 'Phone',
      devicePlatform: 'android',
      deviceFingerprint: DEVICE
    });
    assert.equal(again.ok, false);
  })
);

test(
  'a wrong code, a proof for another certificate, and another device are all refused',
  withManager((pm) => {
    const code = start(pm).pairingCode!;
    const wrongCode = request(pm, proofFor(pm, code === 'AAAAAAAA' ? 'CCCCCCCC' : 'AAAAAAAA'));
    assert.deepEqual(wrongCode.ok === false && wrongCode.code, 'invalid_code');

    const otherCert = request(pm, proofFor(pm, code, OTHER_PIN));
    assert.deepEqual(otherCert.ok === false && otherCert.code, 'invalid_code');

    const otherDevice = request(pm, proofFor(pm, code, PIN, 'someone-else'), DEVICE);
    assert.deepEqual(otherDevice.ok === false && otherDevice.code, 'invalid_code');

    assert.equal(pm.getStatus().state, 'qr_generated', 'session survives a few wrong tries');
    assert.equal(request(pm, proofFor(pm, code)).ok, true);
  })
);

test(
  'five wrong tries cancel the session even if the sixth would be right',
  withManager((pm) => {
    const code = start(pm).pairingCode!;
    const wrong = proofFor(pm, code === 'AAAAAAAA' ? 'CCCCCCCC' : 'AAAAAAAA');
    for (let i = 0; i < 5; i += 1) assert.equal(request(pm, wrong).ok, false);
    assert.equal(pm.getCodeParams(), null);
    assert.equal(pm.getStatus().state, 'cancelled');
  })
);

test(
  'an expired session gives no parameters and refuses a correct proof',
  withManager(async (pm) => {
    const code = start(pm, 10_000).pairingCode!;
    const proof = proofFor(pm, code);
    const realNow = Date.now;
    Date.now = () => realNow() + 11_000;
    try {
      assert.equal(pm.getCodeParams(), null);
      assert.equal(
        pm.submitCodeRequest({
          sessionId: 'whatever',
          proof,
          protocolVersion: PROTOCOL_VERSION,
          deviceName: 'Phone',
          devicePlatform: 'android',
          deviceFingerprint: DEVICE
        }).ok,
        false
      );
    } finally {
      Date.now = realNow;
    }
  })
);

test(
  'starting a new session replaces the old code',
  withManager((pm) => {
    const first = start(pm).pairingCode!;
    const second = start(pm).pairingCode!;
    assert.notEqual(first, second);
    assert.equal(request(pm, proofFor(pm, first)).ok, false);
  })
);

test('the key derivation is slow enough to resist offline guessing', () => {
  assert.ok(CODE_KDF_ITERATIONS >= 10_000);
});

test('protocol validation accepts well-formed code messages and rejects the rest', () => {
  assert.equal(parseClientMessage({ type: 'pairing.code_start' }).ok, true);
  const good = {
    type: 'pairing.code_request',
    payload: {
      protocolVersion: 3,
      sessionId: 'abc',
      proof: 'a'.repeat(64),
      deviceName: 'Phone',
      devicePlatform: 'ios',
      deviceFingerprint: 'fp'
    }
  };
  assert.equal(parseClientMessage(good).ok, true);
  for (const bad of [
    { ...good, payload: { ...good.payload, proof: 'zz' } },
    { ...good, payload: { ...good.payload, proof: 'A'.repeat(64) } },
    { ...good, payload: { ...good.payload, sessionId: '' } },
    { ...good, payload: { ...good.payload, deviceName: 5 } },
    { type: 'pairing.code_request' }
  ]) {
    assert.equal(parseClientMessage(bad as never).ok, false);
  }
});
