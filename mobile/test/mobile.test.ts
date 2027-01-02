import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { parsePairingQr } from '../src/services/qrParser';
import { describePcTrust } from '../src/services/pcTrust';
import { hmacSha256Hex } from '../src/services/cryptoHmac';
import {
  createSecureCredentialStore,
  SecureStoreBackend
} from '../src/services/secureCredentialStore';
import {
  AsyncStorageBackend,
  createSavedPcsStore,
  findSupersededPcs,
  LEGACY_CONNECTION_STORAGE_KEY,
  removeSupersededPcs,
  SAVED_PCS_STORAGE_KEY
} from '../src/services/savedPcsStore';
import { startPairingWithPc } from '../src/services/pairingService';
import {
  MAX_RECONNECT_ATTEMPTS,
  nextReconnectDelayMs,
  reconnectDelayMs,
  RECONNECT_MAX_DELAY_MS,
  shouldResumeOnForeground
} from '../src/services/reconnectPolicy';
import {
  createSecureWebSocketClient,
  formatWebSocketUrl,
  SecureWebSocketClient,
  setNativeTlsWsModuleForTest
} from '../src/services/secureWebSocket';
import type { NativeTlsWsEvents } from '../modules/tapbridge-tls-ws/src';
import { PairingProgressStep, PairingQrPayload, SecureSocketError } from '../src/types/pairing';

import {
  filterByCategory,
  itemCategory,
  mergeCategoryOrder,
  searchItems
} from '../src/services/launcherCategories';
import { buildAppRows, filterApps } from '../src/services/appPickerList';
import { formatFingerprint } from '../src/services/fingerprint';
import { formatRelativeTime } from '../src/services/relativeTime';
import type { LauncherItem } from '../src/types/launcher';

const SAMPLE_SPKI_PIN = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

const makeMemoryAsyncStorage = (): AsyncStorageBackend & { dump: () => Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    async getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    async setItem(key: string, value: string) {
      map.set(key, value);
    },
    async removeItem(key: string) {
      map.delete(key);
    },
    dump: () => map
  };
};

const makeMemorySecureStore = (opts?: { throwOnRead?: boolean }): SecureStoreBackend => {
  const map = new Map<string, string>();
  return {
    async getItemAsync(key: string) {
      if (opts?.throwOnRead) throw new Error('Keychain locked');
      return map.has(key) ? map.get(key)! : null;
    },
    async setItemAsync(key: string, value: string) {
      map.set(key, value);
    },
    async deleteItemAsync(key: string) {
      map.delete(key);
    }
  };
};

const sampleQr = (overrides?: Partial<PairingQrPayload>): PairingQrPayload => ({
  protocolVersion: 3,
  ip: '192.168.1.42',
  port: 5050,
  useTls: true,
  pcId: 'pc-alpha-1',
  pcName: 'Studio Desktop',
  pinFormat: 'spki-sha256',
  spkiPin: SAMPLE_SPKI_PIN,
  certFingerprint: 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
  sessionId: 'sess-1234',
  challenge: 'chal-abcd',
  expiresAt: Date.now() + 60_000,
  ...overrides
});

class MockSecureSocket implements SecureWebSocketClient {
  sent: string[] = [];
  closed = false;
  open = false;
  closedWith: { code?: number; reason?: string } | null = null;
  private openCb: (() => void) | null = null;
  private messageCb: ((msg: string) => void) | null = null;
  private errorCb: ((err: SecureSocketError) => void) | null = null;
  private closeCb: ((code: number, reason: string) => void) | null = null;

  connect() {}
  send(data: string): boolean {
    if (!this.open || this.closed) return false;
    this.sent.push(data);
    return true;
  }
  close(code?: number, reason?: string) {
    this.open = false;
    this.closed = true;
    this.closedWith = { code, reason };
  }
  isConnected() {
    return this.open && !this.closed;
  }
  onOpen(cb: () => void) {
    this.openCb = cb;
  }
  onMessage(cb: (msg: string) => void) {
    this.messageCb = cb;
  }
  onError(cb: (err: SecureSocketError) => void) {
    this.errorCb = cb;
  }
  onClose(cb: (code: number, reason: string) => void) {
    this.closeCb = cb;
  }

  emitOpen() {
    this.open = true;
    this.openCb?.();
  }
  emitMessage(payload: unknown) {
    this.messageCb?.(JSON.stringify(payload));
  }
  emitError(err: SecureSocketError) {
    this.open = false;
    this.errorCb?.(err);
    this.closeCb?.(1006, err.message);
  }
}

test('parsePairingQr validates v3 SPKI URIs and rejects legacy, tampered, or insecure payloads', () => {
  const now = 1_700_000_000_000;
  const encodedPin = encodeURIComponent(SAMPLE_SPKI_PIN);
  const validUri =
    `tapbridge://pair?v=3&ip=192.168.1.25&port=5050&tls=1&pcId=pc-1&pcName=MyPC` +
    `&pinAlg=spki-sha256&pin=${encodedPin}&fp=aa:bb:cc:dd&sid=sess-1&chal=chal-1&exp=${now + 120_000}`;

  const valid = parsePairingQr(validUri, now);
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.payload.protocolVersion, 3);
    assert.equal(valid.payload.pinFormat, 'spki-sha256');
    assert.equal(valid.payload.spkiPin, SAMPLE_SPKI_PIN);
    assert.equal(valid.payload.certFingerprint, 'AA:BB:CC:DD');
  }

  // Legacy JSON rejected
  const legacyJson = parsePairingQr(
    JSON.stringify({ ip: '192.168.1.10', port: 5050, token: 'legacy-secret' }),
    now
  );
  assert.equal(legacyJson.ok, false);
  if (!legacyJson.ok) assert.equal(legacyJson.code, 'legacy_token');

  // Legacy v2 rejected (requires v3 SPKI pinning)
  const v2 = parsePairingQr(validUri.replace('v=3', 'v=2'), now);
  assert.equal(v2.ok, false);
  if (!v2.ok) assert.equal(v2.code, 'unsupported_version');

  // Unsupported pin algorithm rejected
  const badAlg = parsePairingQr(validUri.replace('pinAlg=spki-sha256', 'pinAlg=der-sha256'), now);
  assert.equal(badAlg.ok, false);
  if (!badAlg.ok) assert.equal(badAlg.code, 'unsupported_pin_format');

  // Invalid / truncated SPKI pin rejected
  const badPin = parsePairingQr(validUri.replace(encodedPin, 'invalid-pin'), now);
  assert.equal(badPin.ok, false);

  // Expired rejected
  const expired = parsePairingQr(validUri.replace(String(now + 120_000), String(now - 1000)), now);
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.code, 'expired');

  // Authority injection rejected
  const authInject = parsePairingQr(
    validUri.replace('ip=192.168.1.25', 'ip=evil@192.168.1.25'),
    now
  );
  assert.equal(authInject.ok, false);

  // Plaintext ws:// rejected when disallowed
  const prodPlaintext = parsePairingQr(validUri.replace('tls=1', 'tls=0'), now, {
    allowInsecureDevWs: false
  });
  assert.equal(prodPlaintext.ok, false);
});

test('createSecureWebSocketClient fails closed when native module unavailable or pin invalid', async () => {
  // Missing/unavailable native module in Node/Expo Go must fail closed (never fall back to JS WebSocket).
  const errs: SecureSocketError[] = [];
  const client = createSecureWebSocketClient({
    url: 'wss://192.168.1.42:5050',
    expectedPin: SAMPLE_SPKI_PIN,
    pinFormat: 'spki-sha256'
  });
  client.onError((e) => errs.push(e));
  client.connect();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(errs.length, 1);
  assert.equal(errs[0].code, 'TLS_UNSUPPORTED');
  assert.equal(client.send('hello'), false);

  // Invalid pin rejected with CERTIFICATE_INVALID
  const badPinErrs: SecureSocketError[] = [];
  const badPinClient = createSecureWebSocketClient({
    url: 'wss://192.168.1.42:5050',
    expectedPin: 'bad-pin',
    pinFormat: 'spki-sha256'
  });
  badPinClient.onError((e) => badPinErrs.push(e));
  badPinClient.connect();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(badPinErrs[0]?.code, 'CERTIFICATE_INVALID');

  // Plaintext ws:// without allowInsecureDevWs fails closed with TLS_UNSUPPORTED
  const plainErrs: SecureSocketError[] = [];
  const plainClient = createSecureWebSocketClient({
    url: 'ws://192.168.1.42:5050',
    expectedPin: SAMPLE_SPKI_PIN,
    allowInsecureDevWs: false
  });
  plainClient.onError((e) => plainErrs.push(e));
  plainClient.connect();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(plainErrs[0]?.code, 'TLS_UNSUPPORTED');
});

test('hmacSha256Hex matches Node crypto createHmac across short, long, and UTF-8 inputs', () => {
  const vectors: [string, string][] = [
    ['short-key', 'nonce-1|dev-1|pin-base64'],
    ['k'.repeat(90), 'long-key-exceeding-block-size-payload'],
    ['unicode-key-🔑', 'TapBridge-🚀-UTF8-payload']
  ];
  for (const [key, msg] of vectors) {
    const expected = crypto.createHmac('sha256', key).update(msg).digest('hex');
    assert.equal(hmacSha256Hex(key, msg), expected);
  }
});

test('secureCredentialStore handles v3 SPKI save/read/delete, legacy unpinned detection, corruption, and unavailability', async () => {
  const backend = makeMemorySecureStore();
  const store = createSecureCredentialStore(backend);

  assert.deepEqual(await store.getPcCredential('pc-1'), { ok: false, reason: 'missing' });

  await store.savePcCredential('pc-1', {
    credential: 'cred-secret-xyz',
    pinFormat: 'spki-sha256',
    spkiPin: SAMPLE_SPKI_PIN,
    certFingerprint: 'AA:BB:CC',
    deviceId: 'dev-1'
  });
  const okRes = await store.getPcCredential('pc-1');
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.secrets.credential, 'cred-secret-xyz');
    assert.equal(okRes.secrets.spkiPin, SAMPLE_SPKI_PIN);
  }

  // Legacy credential missing spkiPin returns legacy_unpinned
  await backend.setItemAsync(
    'tapbridge_cred_pc-1',
    JSON.stringify({ credential: 'x', certFingerprint: 'AA', deviceId: 'dev-1' })
  );
  assert.deepEqual(await store.getPcCredential('pc-1'), { ok: false, reason: 'legacy_unpinned' });

  await backend.setItemAsync('tapbridge_cred_pc-1', JSON.stringify({ deviceId: 'dev-1' }));
  assert.deepEqual(await store.getPcCredential('pc-1'), { ok: false, reason: 'corrupted' });

  await store.deletePcCredential('pc-1');
  assert.deepEqual(await store.getPcCredential('pc-1'), { ok: false, reason: 'missing' });

  const lockedStore = createSecureCredentialStore(makeMemorySecureStore({ throwOnRead: true }));
  assert.deepEqual(await lockedStore.getPcCredential('pc-1'), {
    ok: false,
    reason: 'unavailable'
  });
});

test('a failed read never lets a change overwrite the saved PCs', async () => {
  const memory = makeMemoryAsyncStorage();
  const writes: string[] = [];
  let failReads = false;
  let failWrites = false;
  const storage: AsyncStorageBackend = {
    getItem: async (key) => {
      if (failReads) throw new Error('storage unavailable');
      return memory.getItem(key);
    },
    setItem: async (key, value) => {
      if (failWrites) throw new Error('write failed');
      writes.push(key);
      return memory.setItem(key, value);
    },
    removeItem: (key) => memory.removeItem(key)
  };
  const deleted: string[] = [];
  const store = createSavedPcsStore(storage, {
    deletePcCredential: async (pcId: string) => {
      deleted.push(pcId);
    }
  });
  const record = (pcId: string) => ({
    pcId,
    pcName: pcId,
    ip: '192.168.1.15',
    port: 5050,
    useTls: true,
    pinFormat: 'spki-sha256' as const,
    spkiPin: SAMPLE_SPKI_PIN,
    certFingerprint: 'AA:BB',
    deviceId: 'dev-1',
    pairedAt: 1,
    lastConnectedAt: null,
    lastVerifiedAt: null,
    credentialVersion: 1
  });
  await store.savePcRecord(record('pc-1'));
  await store.savePcRecord(record('pc-2'));
  const writesBefore = writes.length;

  failReads = true;
  const failsWith = async (run: () => Promise<unknown>) => {
    try {
      await run();
      return false;
    } catch {
      return true;
    }
  };
  assert.equal(await failsWith(() => store.savePcRecord(record('pc-3'))), true);
  assert.equal(await failsWith(() => store.updateSavedPc('pc-1', { pcName: 'New' })), true);
  assert.equal(await failsWith(() => store.removeSavedPcRecord('pc-1')), true);
  assert.equal(await failsWith(() => store.forgetPc('pc-1')), true);
  assert.equal(writes.length, writesBefore, 'nothing was written');
  assert.deepEqual(deleted, [], 'no credential was deleted');
  assert.deepEqual(await store.loadSavedPcs(), [], 'display falls back to an empty list');

  // A failed write also leaves the PC and its credential untouched.
  failReads = false;
  failWrites = true;
  assert.equal(await failsWith(() => store.forgetPc('pc-1')), true);
  assert.deepEqual(deleted, [], 'no credential was deleted after a failed write');
  failWrites = false;

  assert.deepEqual((await store.loadSavedPcs()).map((item) => item.pcId).sort(), ['pc-1', 'pc-2']);
  const afterForget = await store.forgetPc('pc-1');
  assert.deepEqual(
    afterForget.map((item) => item.pcId),
    ['pc-2']
  );
  assert.deepEqual(deleted, ['pc-1']);
});

const failsToLoad = async (store: ReturnType<typeof createSecureCredentialStore>) => {
  try {
    await store.getOrCreateDeviceFingerprint();
    return false;
  } catch {
    return true;
  }
};

test('device fingerprint is stable and fails instead of returning a throwaway ID', async () => {
  const backend = makeMemorySecureStore();
  const store = createSecureCredentialStore(backend);
  const first = await store.getOrCreateDeviceFingerprint();
  assert.match(first, /^mob_[0-9a-f]{32}$/);
  assert.equal(await store.getOrCreateDeviceFingerprint(), first);

  const unreadable = createSecureCredentialStore(makeMemorySecureStore({ throwOnRead: true }));
  assert.equal(await failsToLoad(unreadable), true);

  const base = makeMemorySecureStore();
  const unwritable = createSecureCredentialStore({
    ...base,
    setItemAsync: async () => {
      throw new Error('Keychain write failed');
    }
  });
  assert.equal(await failsToLoad(unwritable), true);
});

test('findSupersededPcs flags only other PC IDs at the same address', () => {
  const rec = (pcId: string, ip: string, port: number) => ({
    pcId,
    pcName: pcId,
    ip,
    port,
    useTls: true,
    pinFormat: 'spki-sha256' as const,
    spkiPin: SAMPLE_SPKI_PIN,
    certFingerprint: 'AA:BB',
    deviceId: 'dev-1',
    pairedAt: 1,
    lastConnectedAt: null,
    lastVerifiedAt: null,
    credentialVersion: 1
  });
  const saved = [
    rec('pc-new', '192.168.1.15', 5050),
    rec('pc-old', '192.168.1.15', 5050),
    rec('pc-port', '192.168.1.15', 6060),
    rec('pc-other', '192.168.1.99', 5050)
  ];
  const found = findSupersededPcs(saved, { pcId: 'pc-new', ip: '192.168.1.15', port: 5050 });
  assert.deepEqual(
    found.map((item) => item.pcId),
    ['pc-old']
  );
  assert.deepEqual(findSupersededPcs([], { pcId: 'pc-new', ip: '1.1.1.1', port: 1 }), []);
});

test('removeSupersededPcs keeps what was not removed when a removal fails', async () => {
  const rec = (pcId: string) => ({
    pcId,
    pcName: pcId,
    ip: '192.168.1.15',
    port: 5050,
    useTls: true,
    pinFormat: 'spki-sha256' as const,
    spkiPin: SAMPLE_SPKI_PIN,
    certFingerprint: 'AA:BB',
    deviceId: 'dev-1',
    pairedAt: 1,
    lastConnectedAt: null,
    lastVerifiedAt: null,
    credentialVersion: 1
  });
  const current = [rec('pc-new'), rec('pc-old-1'), rec('pc-old-2')];
  const store = {
    forgetPc: async (pcId: string) => {
      if (pcId === 'pc-old-2') throw new Error('storage failed');
      return current.filter((item) => item.pcId !== pcId);
    }
  };
  const failed = await removeSupersededPcs(current, [rec('pc-old-1'), rec('pc-old-2')], store);
  assert.equal(failed.ok, false);
  assert.deepEqual(
    failed.saved.map((item) => item.pcId),
    ['pc-new', 'pc-old-2']
  );

  const done = await removeSupersededPcs(
    [rec('pc-new'), rec('pc-old-1')],
    [rec('pc-old-1')],
    store
  );
  assert.equal(done.ok, true);
  assert.deepEqual(
    done.saved.map((item) => item.pcId),
    ['pc-new']
  );
});

test('cancelling while the device ID loads does not report a late failure', async () => {
  const memory = createSecureCredentialStore(makeMemorySecureStore());
  const credStore = {
    savePcCredential: memory.savePcCredential,
    getOrCreateDeviceFingerprint: async () => {
      await new Promise((r) => setTimeout(r, 30));
      throw new Error('Keychain locked');
    }
  };
  const pcStore = createSavedPcsStore(makeMemoryAsyncStorage(), memory);
  const socket = new MockSecureSocket();
  const steps: PairingProgressStep[] = [];
  const handle = startPairingWithPc(
    {
      qr: codeModeQr(),
      code: 'K7M39QXP',
      deviceName: 'Pixel',
      devicePlatform: 'android',
      onStep: (s) => steps.push(s)
    },
    {
      probePin: async () => ({ ok: true, spkiPin: SAMPLE_SPKI_PIN }),
      createSocket: () => socket,
      credStore,
      pcStore
    }
  );
  await new Promise((r) => setTimeout(r, 5));
  socket.emitOpen();
  socket.emitMessage({
    type: 'connection.status',
    payload: {
      state: 'connected',
      pcId: 'pc-learned',
      pcName: 'Studio Desktop',
      certFingerprint: 'AA:BB',
      spkiPin: SAMPLE_SPKI_PIN,
      pinFormat: 'spki-sha256',
      protocolVersion: 3,
      transport: 'wss'
    }
  });
  await new Promise((r) => setTimeout(r, 10));
  socket.emitMessage({
    type: 'pairing.code_params',
    payload: { sessionId: 'sess-code', salt: '00112233445566778899aabbccddeeff', iterations: 20 }
  });
  await new Promise((r) => setTimeout(r, 5));
  handle.cancel();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(steps.includes('failed'), false);
});

test('savedPcsStore purges legacy token storage and separates secrets from AsyncStorage', async () => {
  const asyncBackend = makeMemoryAsyncStorage();
  const credBackend = makeMemorySecureStore();
  const credStore = createSecureCredentialStore(credBackend);
  const pcStore = createSavedPcsStore(asyncBackend, credStore);

  await asyncBackend.setItem(
    LEGACY_CONNECTION_STORAGE_KEY,
    JSON.stringify({ host: '192.168.1.15', port: 5050, token: 'old-shared-token' })
  );

  const migration = await pcStore.migrateLegacyConnectionStorage();
  assert.deepEqual(migration, { migrated: true, legacyHost: '192.168.1.15', legacyPort: 5050 });

  await credStore.savePcCredential('pc-1', {
    credential: 'TOP_SECRET_CREDENTIAL',
    pinFormat: 'spki-sha256',
    spkiPin: SAMPLE_SPKI_PIN,
    certFingerprint: 'AA:BB',
    deviceId: 'dev-1'
  });
  await pcStore.savePcRecord({
    pcId: 'pc-1',
    pcName: 'Desk PC',
    ip: '192.168.1.15',
    port: 5050,
    useTls: true,
    pinFormat: 'spki-sha256',
    spkiPin: SAMPLE_SPKI_PIN,
    certFingerprint: 'AA:BB',
    deviceId: 'dev-1',
    pairedAt: 1000,
    lastConnectedAt: null,
    lastVerifiedAt: 1000,
    credentialVersion: 1
  });
  await pcStore.setActivePcId('pc-1');

  const storedMetadataRaw = await asyncBackend.getItem(SAVED_PCS_STORAGE_KEY);
  assert.notEqual(storedMetadataRaw, null);
  assert.equal((storedMetadataRaw ?? '').includes('TOP_SECRET_CREDENTIAL'), false);

  const remaining = await pcStore.forgetPc('pc-1');
  assert.equal(remaining.length, 0);
  assert.equal(await pcStore.getActivePcId(), null);
});

test('startPairingWithPc enforces native TLS verification before sending credentials and blocks negative TLS attacks', async () => {
  // 1. Happy path with verified TLS + SPKI pin
  {
    const asyncBackend = makeMemoryAsyncStorage();
    const credStore = createSecureCredentialStore(makeMemorySecureStore());
    const pcStore = createSavedPcsStore(asyncBackend, credStore);
    const socket = new MockSecureSocket();
    const steps: PairingProgressStep[] = [];
    const qr = sampleQr();

    const handle = startPairingWithPc(
      {
        qr,
        deviceName: 'Pixel Test',
        devicePlatform: 'android',
        onStep: (s) => steps.push(s)
      },
      {
        createSocket: (opts) => {
          assert.equal(opts.url, 'wss://192.168.1.42:5050');
          assert.equal(opts.expectedPin, qr.spkiPin);
          return socket;
        },
        credStore,
        pcStore
      }
    );

    socket.emitOpen();
    socket.emitMessage({
      type: 'connection.status',
      payload: {
        state: 'connected',
        pcId: qr.pcId,
        pcName: qr.pcName,
        certFingerprint: qr.certFingerprint,
        spkiPin: qr.spkiPin,
        pinFormat: 'spki-sha256',
        protocolVersion: 3,
        transport: 'wss'
      }
    });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(socket.sent.length, 1);
    const reqMsg = JSON.parse(socket.sent[0]);
    assert.equal(reqMsg.type, 'pairing.request');
    assert.equal(reqMsg.payload.protocolVersion, 3);

    socket.emitMessage({
      type: 'pairing.status',
      payload: { sessionId: qr.sessionId, state: 'pending_approval' }
    });
    socket.emitMessage({
      type: 'pairing.complete',
      payload: {
        sessionId: qr.sessionId,
        deviceId: 'dev-paired-1',
        credential: 'paired-secret-123',
        pcId: qr.pcId,
        pcName: qr.pcName,
        certFingerprint: qr.certFingerprint,
        spkiPin: qr.spkiPin,
        pinFormat: 'spki-sha256',
        protocolVersion: 3
      }
    });

    const result = await handle.promise;
    assert.equal(result.ok, true);
    assert.ok(steps.includes('verifying_certificate'));
    assert.ok(steps.includes('waiting_approval'));
    assert.ok(steps.includes('completed'));

    const saved = await pcStore.loadSavedPcs();
    assert.equal(saved[0]?.spkiPin, qr.spkiPin);
    assert.ok(typeof saved[0]?.lastVerifiedAt === 'number');
  }

  // 2. Native TLS handshake errors block before any credentials/pairing messages are sent
  for (const code of [
    'CERTIFICATE_PIN_MISMATCH',
    'CERTIFICATE_EXPIRED',
    'HOSTNAME_MISMATCH'
  ] as const) {
    const credStore = createSecureCredentialStore(makeMemorySecureStore());
    const pcStore = createSavedPcsStore(makeMemoryAsyncStorage(), credStore);
    const socket = new MockSecureSocket();
    const qr = sampleQr();

    const handle = startPairingWithPc(
      { qr, deviceName: 'Pixel', devicePlatform: 'android' },
      { createSocket: () => socket, credStore, pcStore }
    );

    socket.emitError({ code, message: `Native error: ${code}` });
    const res = await handle.promise;
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.errorCode, code);
    }
    assert.equal(socket.sent.length, 0);
    assert.equal((await pcStore.loadSavedPcs()).length, 0);
  }

  // 3. Message arriving without prior native onOpen verification is rejected immediately
  {
    const credStore = createSecureCredentialStore(makeMemorySecureStore());
    const pcStore = createSavedPcsStore(makeMemoryAsyncStorage(), credStore);
    const socket = new MockSecureSocket();
    const qr = sampleQr();

    const handle = startPairingWithPc(
      { qr, deviceName: 'Pixel', devicePlatform: 'android' },
      { createSocket: () => socket, credStore, pcStore }
    );
    socket.emitMessage({
      type: 'connection.status',
      payload: {
        state: 'connected',
        pcId: qr.pcId,
        pcName: qr.pcName,
        certFingerprint: qr.certFingerprint,
        spkiPin: qr.spkiPin,
        pinFormat: 'spki-sha256',
        protocolVersion: 3,
        transport: 'wss'
      }
    });
    const res = await handle.promise;
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.errorCode, 'TLS_HANDSHAKE_FAILED');
    assert.equal(socket.sent.length, 0);
  }

  // 4. Server spoofed connection.status with wrong SPKI pin is blocked before sending pairing request
  {
    const credStore = createSecureCredentialStore(makeMemorySecureStore());
    const pcStore = createSavedPcsStore(makeMemoryAsyncStorage(), credStore);
    const socket = new MockSecureSocket();
    const qr = sampleQr();

    const handle = startPairingWithPc(
      { qr, deviceName: 'Pixel', devicePlatform: 'android' },
      { createSocket: () => socket, credStore, pcStore }
    );
    socket.emitOpen();
    socket.emitMessage({
      type: 'connection.status',
      payload: {
        state: 'connected',
        pcId: qr.pcId,
        pcName: qr.pcName,
        certFingerprint: qr.certFingerprint,
        spkiPin: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=',
        pinFormat: 'spki-sha256',
        protocolVersion: 3,
        transport: 'wss'
      }
    });
    const res = await handle.promise;
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.errorCode, 'CERTIFICATE_PIN_MISMATCH');
    assert.equal(socket.sent.length, 0);
  }
});

test('formatWebSocketUrl brackets IPv6 literals and NativePinnedWebSocketClient cleans listeners on error', async () => {
  assert.equal(formatWebSocketUrl('wss', '192.168.1.10', 8443), 'wss://192.168.1.10:8443');
  assert.equal(formatWebSocketUrl('wss', 'fd00::12', 8443), 'wss://[fd00::12]:8443');
  assert.equal(formatWebSocketUrl('wss', '[::1]', 8443), 'wss://[::1]:8443');

  type AnyListener = (ev: {
    connectionId: string;
    code?: string | number;
    message?: string;
    reason?: string;
    data?: string;
  }) => void;
  const listeners = new Map<keyof NativeTlsWsEvents, Set<AnyListener>>();
  let removedCount = 0;

  setNativeTlsWsModuleForTest({
    probeCertificate: () => {},
    connect: (connectionId: string) => {
      queueMicrotask(() => {
        for (const fn of listeners.get('onError') ?? []) {
          fn({ connectionId, code: 'CERTIFICATE_PIN_MISMATCH', message: 'pin mismatch' });
        }
      });
    },
    send: () => false,
    close: () => {},
    addListener: <K extends keyof NativeTlsWsEvents>(event: K, listener: NativeTlsWsEvents[K]) => {
      const set = listeners.get(event) ?? new Set<AnyListener>();
      const wrapped = listener as AnyListener;
      set.add(wrapped);
      listeners.set(event, set);
      return {
        remove: () => {
          removedCount += 1;
          set.delete(wrapped);
        }
      };
    }
  });

  try {
    const client = createSecureWebSocketClient({
      url: 'wss://[fd00::12]:8443',
      expectedPin: SAMPLE_SPKI_PIN,
      pinFormat: 'spki-sha256'
    });
    const errors: SecureSocketError[] = [];
    let closedCount = 0;
    client.onError((e) => errors.push(e));
    client.onClose(() => {
      closedCount += 1;
    });
    client.connect();

    await new Promise((r) => setTimeout(r, 85));
    assert.equal(errors[0]?.code, 'CERTIFICATE_PIN_MISMATCH');
    assert.equal(closedCount, 1);
    assert.equal(removedCount, 4);
  } finally {
    setNativeTlsWsModuleForTest(null);
  }
});

test('reconnectDelayMs doubles per attempt and caps at the maximum', () => {
  assert.equal(reconnectDelayMs(0), 1_000);
  assert.equal(reconnectDelayMs(1), 2_000);
  assert.equal(reconnectDelayMs(3), 8_000);
  assert.equal(reconnectDelayMs(20), RECONNECT_MAX_DELAY_MS);
});

test('reconnectDelayMs treats invalid attempts as the first attempt', () => {
  assert.equal(reconnectDelayMs(-4), 1_000);
  assert.equal(reconnectDelayMs(Number.NaN), 1_000);
});

test('automatic reconnects stop after the attempt limit', () => {
  const delays: number[] = [];
  let attempt = 0;
  for (;;) {
    const delay = nextReconnectDelayMs(attempt);
    if (delay === null) break;
    delays.push(delay);
    attempt += 1;
    assert.ok(attempt <= 100, 'reconnects must be bounded');
  }
  assert.deepEqual(delays, [1_000, 2_000, 4_000]);
  assert.equal(attempt, MAX_RECONNECT_ATTEMPTS);
  assert.equal(nextReconnectDelayMs(MAX_RECONNECT_ATTEMPTS + 5), null);
});

test('a reset attempt count gets the full set of reconnects again', () => {
  assert.equal(nextReconnectDelayMs(MAX_RECONNECT_ATTEMPTS), null);
  assert.equal(nextReconnectDelayMs(0), 1_000);
});

test('shouldResumeOnForeground only fires on a background-to-active change while unauthenticated', () => {
  const base = {
    appState: 'active',
    previousAppState: 'background',
    wantsConnection: true,
    authenticated: false
  };
  assert.equal(shouldResumeOnForeground(base), true);
  assert.equal(shouldResumeOnForeground({ ...base, previousAppState: 'active' }), false);
  assert.equal(shouldResumeOnForeground({ ...base, appState: 'background' }), false);
  assert.equal(shouldResumeOnForeground({ ...base, wantsConnection: false }), false);
  assert.equal(shouldResumeOnForeground({ ...base, authenticated: true }), false);
});

const makeItem = (id: string, category?: LauncherItem['category']): LauncherItem => ({
  id,
  name: id,
  kind: 'app',
  target: id,
  icon: { set: 'Ionicons', name: 'apps', color: '#fff' },
  category
});

test('items without a category belong to Work', () => {
  assert.equal(itemCategory(makeItem('a')), 'work');
  assert.equal(itemCategory({ ...makeItem('a'), category: 'bogus' as never }), 'work');
  assert.deepEqual(
    filterByCategory([makeItem('a'), makeItem('b', 'games')], 'work').map((i) => i.id),
    ['a']
  );
});

test('reordering one category keeps other categories in place', () => {
  const all = [
    makeItem('w1', 'work'),
    makeItem('g1', 'games'),
    makeItem('w2', 'work'),
    makeItem('m1', 'media')
  ];
  const merged = mergeCategoryOrder(all, [all[2], all[0]], 'work');
  assert.deepEqual(
    merged.map((i) => i.id),
    ['w2', 'g1', 'w1', 'm1']
  );
});

test('search matches name or target across categories and ignores case', () => {
  const all = [
    { ...makeItem('Chrome', 'work'), target: '/usr/bin/chrome' },
    { ...makeItem('Spotify', 'media'), target: 'spotify' }
  ];
  assert.deepEqual(
    searchItems(all, ' SPOT ').map((i) => i.id),
    ['Spotify']
  );
  assert.deepEqual(
    searchItems(all, 'bin/chr').map((i) => i.id),
    ['Chrome']
  );
  assert.equal(searchItems(all, '   ').length, 2);
  assert.equal(searchItems(all, 'zzz').length, 0);
});

const pickerApps = [
  { id: 'z', name: 'Zoom', target: 'zoom' },
  { id: 'a', name: 'arc', target: '/opt/arc' },
  { id: '1', name: '1Password', target: 'op' },
  { id: 'c', name: 'Chrome', target: 'chrome' }
];

test('app picker groups apps alphabetically with a hash group last', () => {
  const rows = buildAppRows(pickerApps);
  assert.deepEqual(
    rows.map((r) => (r.kind === 'header' ? r.letter : r.app.id)),
    ['A', 'a', 'C', 'c', 'Z', 'z', '#', '1']
  );
});

test('app picker filters by query, running and added state', () => {
  const added = new Set(['c']);
  const running = new Set(['z', 'c']);
  assert.deepEqual(
    filterApps(pickerApps, 'ARC', 'all', added, running).map((a) => a.id),
    ['a']
  );
  assert.deepEqual(
    filterApps(pickerApps, '', 'running', added, running).map((a) => a.id),
    ['z', 'c']
  );
  assert.deepEqual(
    filterApps(pickerApps, '', 'added', added, running).map((a) => a.id),
    ['c']
  );
  assert.deepEqual(
    filterApps(pickerApps, '', 'new', added, running).map((a) => a.id),
    ['z', 'a', '1']
  );
});

test('formatFingerprint shortens a fingerprint for display', () => {
  assert.equal(formatFingerprint('a4:9f:12:7c:88:1d:00:ff'), 'A4 9F 12 7C · 88 1D');
  assert.equal(formatFingerprint('a49f'), 'A4 9F');
  assert.equal(formatFingerprint(undefined), 'Not available');
});

test('formatRelativeTime describes elapsed time', () => {
  const now = 1_000_000_000;
  assert.equal(formatRelativeTime(now - 10_000, now), 'just now');
  assert.equal(formatRelativeTime(now - 2 * 60_000, now), '2 minutes ago');
  assert.equal(formatRelativeTime(now - 60 * 60_000, now), '1 hour ago');
  assert.equal(formatRelativeTime(now - 3 * 86_400_000, now), '3 days ago');
  assert.equal(formatRelativeTime(null, now), 'a while ago');
});

test('describePcTrust gives a plain label without exposing pin or address', () => {
  assert.deepEqual(describePcTrust({ useTls: true, spkiPin: 'abc' }), {
    label: 'Secure',
    tone: 'success'
  });
  assert.deepEqual(describePcTrust({ useTls: true, spkiPin: '' }), {
    label: 'Re-pair needed',
    tone: 'danger'
  });
  assert.deepEqual(describePcTrust({ useTls: false, spkiPin: 'abc' }), {
    label: 'Not encrypted (dev)',
    tone: 'warning'
  });
});

const codeModeQr = (): PairingQrPayload =>
  sampleQr({
    pcId: '',
    pcName: 'your PC',
    spkiPin: '',
    certFingerprint: '',
    sessionId: '',
    challenge: ''
  });

test('pairing with a code probes the PC pin, pins to it and sends a proof bound to it', async () => {
  const credStore = createSecureCredentialStore(makeMemorySecureStore());
  const pcStore = createSavedPcsStore(makeMemoryAsyncStorage(), credStore);
  const socket = new MockSecureSocket();
  const steps: PairingProgressStep[] = [];
  const probed: string[] = [];

  const handle = startPairingWithPc(
    {
      qr: codeModeQr(),
      code: 'K7M39QXP',
      deviceName: 'Pixel',
      devicePlatform: 'android',
      onStep: (s) => steps.push(s)
    },
    {
      probePin: async (host, port) => {
        probed.push(`${host}:${port}`);
        return { ok: true, spkiPin: SAMPLE_SPKI_PIN };
      },
      createSocket: (opts) => {
        assert.equal(opts.expectedPin, SAMPLE_SPKI_PIN);
        return socket;
      },
      credStore,
      pcStore
    }
  );

  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(probed, ['192.168.1.42:5050']);
  socket.emitOpen();
  socket.emitMessage({
    type: 'connection.status',
    payload: {
      state: 'connected',
      pcId: 'pc-learned',
      pcName: 'Studio Desktop',
      certFingerprint: 'AA:BB',
      spkiPin: SAMPLE_SPKI_PIN,
      pinFormat: 'spki-sha256',
      protocolVersion: 3,
      transport: 'wss'
    }
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(JSON.parse(socket.sent[0]).type, 'pairing.code_start');

  socket.emitMessage({
    type: 'pairing.code_params',
    payload: { sessionId: 'sess-code', salt: '00112233445566778899aabbccddeeff', iterations: 20 }
  });
  await new Promise((r) => setTimeout(r, 20));
  const request = JSON.parse(socket.sent[1]);
  assert.equal(request.type, 'pairing.code_request');
  assert.equal(request.payload.sessionId, 'sess-code');
  const key = crypto.pbkdf2Sync(
    'K7M39QXP',
    Buffer.from('00112233445566778899aabbccddeeff', 'hex'),
    20,
    32,
    'sha256'
  );
  const expected = crypto
    .createHmac('sha256', key)
    .update(
      ['tapbridge-code-v1', SAMPLE_SPKI_PIN, 'sess-code', request.payload.deviceFingerprint].join(
        '|'
      )
    )
    .digest('hex');
  assert.equal(request.payload.proof, expected);
  assert.equal(JSON.stringify(request).includes('K7M39QXP'), false, 'the code is never sent');

  socket.emitMessage({
    type: 'pairing.complete',
    payload: {
      sessionId: 'sess-code',
      deviceId: 'dev-1',
      credential: 'secret-credential-xyz',
      pcId: 'pc-learned',
      pcName: 'Studio Desktop',
      certFingerprint: 'AA:BB',
      spkiPin: SAMPLE_SPKI_PIN,
      pinFormat: 'spki-sha256',
      protocolVersion: 3
    }
  });
  const result = await handle.promise;
  assert.equal(result.ok, true);
  const saved = await pcStore.loadSavedPcs();
  assert.equal(saved[0]?.pcId, 'pc-learned');
});

test('pairing with a code fails closed when the pin cannot be read or the PC answers with another pin', async () => {
  {
    const handle = startPairingWithPc(
      { qr: codeModeQr(), code: 'K7M39QXP', deviceName: 'P', devicePlatform: 'android' },
      {
        probePin: async () => ({ ok: false, message: 'no native module' }),
        createSocket: () => {
          throw new Error('must not connect without a pin');
        }
      }
    );
    const result = await handle.promise;
    assert.equal(result.ok, false);
  }
  {
    const socket = new MockSecureSocket();
    const handle = startPairingWithPc(
      { qr: codeModeQr(), code: 'K7M39QXP', deviceName: 'P', devicePlatform: 'android' },
      {
        probePin: async () => ({ ok: true, spkiPin: SAMPLE_SPKI_PIN }),
        createSocket: () => socket
      }
    );
    await new Promise((r) => setTimeout(r, 5));
    socket.emitOpen();
    socket.emitMessage({
      type: 'connection.status',
      payload: {
        state: 'connected',
        pcId: 'pc-x',
        pcName: 'X',
        certFingerprint: 'AA',
        spkiPin: 'Zm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYmFyZm9vYg==',
        pinFormat: 'spki-sha256',
        protocolVersion: 3,
        transport: 'wss'
      }
    });
    const result = await handle.promise;
    assert.equal(result.ok, false);
    assert.equal(socket.sent.length, 0);
  }
});

import { pairingStageState } from '../src/services/pairingSteps';

test('the pairing stage is working until approved, and rejected on any failed end', () => {
  assert.equal(pairingStageState('waiting_approval'), 'working');
  assert.equal(pairingStageState('connecting_tls'), 'working');
  assert.equal(pairingStageState('completed'), 'approved');
  for (const step of ['rejected', 'expired', 'cancelled', 'failed'] as const) {
    assert.equal(pairingStageState(step), 'rejected');
  }
});
