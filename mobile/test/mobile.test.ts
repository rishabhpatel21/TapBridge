import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { parsePairingQr } from '../src/services/qrParser';
import { hmacSha256Hex } from '../src/services/cryptoHmac';
import { createSecureCredentialStore, SecureStoreBackend } from '../src/services/secureCredentialStore';
import {
  AsyncStorageBackend,
  createSavedPcsStore,
  LEGACY_CONNECTION_STORAGE_KEY,
  SAVED_PCS_STORAGE_KEY
} from '../src/services/savedPcsStore';
import { startPairingWithPc, WebSocketLike } from '../src/services/pairingService';
import { PairingProgressStep, PairingQrPayload } from '../src/types/pairing';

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
  protocolVersion: 2,
  ip: '192.168.1.42',
  port: 5050,
  useTls: true,
  pcId: 'pc-alpha-1',
  pcName: 'Studio Desktop',
  certFingerprint: 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99',
  sessionId: 'sess-1234',
  challenge: 'chal-abcd',
  expiresAt: Date.now() + 60_000,
  ...overrides
});

class MockSocket implements WebSocketLike {
  readyState = 1;
  sent: string[] = [];
  closedWith: { code?: number; reason?: string } | null = null;
  onopen: ((event?: unknown) => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event?: { code?: number; reason?: string }) => void) | null = null;

  send(data: string) {
    this.sent.push(data);
  }
  close(code?: number, reason?: string) {
    this.readyState = 3;
    this.closedWith = { code, reason };
  }
  emitOpen() {
    this.onopen?.({});
  }
  emitMessage(payload: unknown) {
    void this.onmessage?.({ data: JSON.stringify(payload) });
  }
}

test('parsePairingQr validates v2 URIs and rejects legacy/expired payloads', () => {
  const now = 1_700_000_000_000;
  const validUri =
    `tapbridge://pair?v=2&ip=192.168.1.25&port=5050&tls=1&pcId=pc-1&pcName=MyPC` +
    `&fp=aa:bb:cc:dd&sid=sess-1&chal=chal-1&exp=${now + 120_000}`;
  const valid = parsePairingQr(validUri, now);
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.payload.ip, '192.168.1.25');
    assert.equal(valid.payload.port, 5050);
    assert.equal(valid.payload.useTls, true);
    assert.equal(valid.payload.certFingerprint, 'AA:BB:CC:DD');
  }

  const legacyJson = parsePairingQr(
    JSON.stringify({ ip: '192.168.1.10', port: 5050, token: 'legacy-secret' }),
    now
  );
  assert.equal(legacyJson.ok, false);
  if (!legacyJson.ok) assert.equal(legacyJson.code, 'legacy_token');

  const legacyUri = parsePairingQr('tapbridge://pair?ip=192.168.1.10&token=secret', now);
  assert.equal(legacyUri.ok, false);
  if (!legacyUri.ok) assert.equal(legacyUri.code, 'legacy_token');

  const v1 = parsePairingQr(validUri.replace('v=2', 'v=1'), now);
  assert.equal(v1.ok, false);
  if (!v1.ok) assert.equal(v1.code, 'unsupported_version');

  const expired = parsePairingQr(validUri.replace(String(now + 120_000), String(now - 1000)), now);
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.code, 'expired');

  const invalid = parsePairingQr('tapbridge://pair?v=2&ip=127.0.0.1&port=99999', now);
  assert.equal(invalid.ok, false);
});

test('hmacSha256Hex matches Node crypto createHmac across short, long, and UTF-8 inputs', () => {
  const vectors: [string, string][] = [
    ['short-key', 'nonce-1|dev-1|AA:BB:CC'],
    ['k'.repeat(90), 'long-key-exceeding-block-size-payload'],
    ['unicode-key-🔑', 'TapBridge-🚀-UTF8-payload']
  ];
  for (const [key, msg] of vectors) {
    const expected = crypto.createHmac('sha256', key).update(msg).digest('hex');
    assert.equal(hmacSha256Hex(key, msg), expected);
  }
});

test('secureCredentialStore handles save/read/delete, corruption, and unavailability', async () => {
  const backend = makeMemorySecureStore();
  const store = createSecureCredentialStore(backend);

  const missing = await store.getPcCredential('pc-1');
  assert.deepEqual(missing, { ok: false, reason: 'missing' });

  await store.savePcCredential('pc-1', {
    credential: 'cred-secret-xyz',
    certFingerprint: 'AA:BB:CC',
    deviceId: 'dev-1'
  });
  const okRes = await store.getPcCredential('pc-1');
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.secrets.credential, 'cred-secret-xyz');
  }

  await backend.setItemAsync('tapbridge_cred_pc-1', JSON.stringify({ deviceId: 'dev-1' }));
  const corrupted = await store.getPcCredential('pc-1');
  assert.deepEqual(corrupted, { ok: false, reason: 'corrupted' });

  await store.deletePcCredential('pc-1');
  assert.deepEqual(await store.getPcCredential('pc-1'), { ok: false, reason: 'missing' });

  const fp1 = await store.getOrCreateDeviceFingerprint();
  const fp2 = await store.getOrCreateDeviceFingerprint();
  assert.equal(fp1, fp2);
  assert.ok(fp1.startsWith('mob_'));

  const lockedStore = createSecureCredentialStore(makeMemorySecureStore({ throwOnRead: true }));
  assert.deepEqual(await lockedStore.getPcCredential('pc-1'), {
    ok: false,
    reason: 'unavailable'
  });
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
  assert.equal(await asyncBackend.getItem(LEGACY_CONNECTION_STORAGE_KEY), null);
  assert.deepEqual(await pcStore.migrateLegacyConnectionStorage(), { migrated: false });

  await credStore.savePcCredential('pc-1', {
    credential: 'TOP_SECRET_CREDENTIAL',
    certFingerprint: 'AA:BB',
    deviceId: 'dev-1'
  });
  await pcStore.savePcRecord({
    pcId: 'pc-1',
    pcName: 'Desk PC',
    ip: '192.168.1.15',
    port: 5050,
    useTls: true,
    certFingerprint: 'AA:BB',
    deviceId: 'dev-1',
    pairedAt: 1000,
    lastConnectedAt: null,
    credentialVersion: 1
  });
  await pcStore.setActivePcId('pc-1');

  const storedMetadataRaw = await asyncBackend.getItem(SAVED_PCS_STORAGE_KEY);
  assert.notEqual(storedMetadataRaw, null);
  assert.equal((storedMetadataRaw ?? '').includes('TOP_SECRET_CREDENTIAL'), false);

  const remaining = await pcStore.forgetPc('pc-1');
  assert.equal(remaining.length, 0);
  assert.equal(await pcStore.getActivePcId(), null);
  assert.deepEqual(await credStore.getPcCredential('pc-1'), { ok: false, reason: 'missing' });
});

test('startPairingWithPc verifies cert fingerprint, handles approval, and blocks mismatches/rejections', async () => {
  // 1. Happy path
  {
    const asyncBackend = makeMemoryAsyncStorage();
    const credStore = createSecureCredentialStore(makeMemorySecureStore());
    const pcStore = createSavedPcsStore(asyncBackend, credStore);
    const socket = new MockSocket();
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
        createWebSocket: (url) => {
          assert.equal(url, 'wss://192.168.1.42:5050');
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
        protocolVersion: 2,
        transport: 'wss'
      }
    });

    await new Promise((r) => setTimeout(r, 10));
    assert.equal(socket.sent.length, 1);
    const reqMsg = JSON.parse(socket.sent[0]);
    assert.equal(reqMsg.type, 'pairing.request');
    assert.equal(reqMsg.payload.sessionId, qr.sessionId);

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
        protocolVersion: 2
      }
    });

    const result = await handle.promise;
    assert.equal(result.ok, true);
    assert.ok(steps.includes('waiting_approval'));
    assert.ok(steps.includes('completed'));

    const storedCred = await credStore.getPcCredential(qr.pcId);
    assert.equal(storedCred.ok, true);
    if (storedCred.ok) {
      assert.equal(storedCred.secrets.credential, 'paired-secret-123');
      assert.equal(storedCred.secrets.deviceId, 'dev-paired-1');
    }
    const savedList = await pcStore.loadSavedPcs();
    assert.equal(savedList.length, 1);
    assert.equal(savedList[0].deviceId, 'dev-paired-1');
  }

  // 2. Certificate mismatch fails closed without sending pairing.request
  {
    const asyncBackend = makeMemoryAsyncStorage();
    const credStore = createSecureCredentialStore(makeMemorySecureStore());
    const pcStore = createSavedPcsStore(asyncBackend, credStore);
    const socket = new MockSocket();
    const qr = sampleQr();

    const handle = startPairingWithPc(
      { qr, deviceName: 'Pixel', devicePlatform: 'android' },
      { createWebSocket: () => socket, credStore, pcStore }
    );

    socket.emitOpen();
    socket.emitMessage({
      type: 'connection.status',
      payload: {
        state: 'connected',
        pcId: qr.pcId,
        pcName: qr.pcName,
        certFingerprint: '00:00:00:00:BAD:FP',
        protocolVersion: 2,
        transport: 'wss'
      }
    });

    const res = await handle.promise;
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.step, 'failed');
      assert.match(res.message, /fingerprint/i);
    }
    assert.equal(socket.sent.length, 0);
  }

  // 3. TLS downgrade blocked
  {
    const credStore = createSecureCredentialStore(makeMemorySecureStore());
    const pcStore = createSavedPcsStore(makeMemoryAsyncStorage(), credStore);
    const socket = new MockSocket();
    const qr = sampleQr({ useTls: true });
    const handle = startPairingWithPc(
      { qr, deviceName: 'Pixel', devicePlatform: 'android' },
      { createWebSocket: () => socket, credStore, pcStore }
    );
    socket.emitOpen();
    socket.emitMessage({
      type: 'connection.status',
      payload: {
        state: 'connected',
        pcId: qr.pcId,
        pcName: qr.pcName,
        certFingerprint: qr.certFingerprint,
        protocolVersion: 2,
        transport: 'ws-dev'
      }
    });
    const res = await handle.promise;
    assert.equal(res.ok, false);
    assert.equal(socket.sent.length, 0);
  }

  // 4. Rejection saves zero secrets
  {
    const asyncBackend = makeMemoryAsyncStorage();
    const credStore = createSecureCredentialStore(makeMemorySecureStore());
    const pcStore = createSavedPcsStore(asyncBackend, credStore);
    const socket = new MockSocket();
    const qr = sampleQr();
    const handle = startPairingWithPc(
      { qr, deviceName: 'Pixel', devicePlatform: 'android' },
      { createWebSocket: () => socket, credStore, pcStore }
    );
    socket.emitOpen();
    socket.emitMessage({
      type: 'connection.status',
      payload: {
        state: 'connected',
        pcId: qr.pcId,
        pcName: qr.pcName,
        certFingerprint: qr.certFingerprint,
        protocolVersion: 2,
        transport: 'wss'
      }
    });
    await new Promise((r) => setTimeout(r, 10));
    socket.emitMessage({
      type: 'pairing.rejected',
      payload: { sessionId: qr.sessionId, message: 'Rejected by owner' }
    });
    const res = await handle.promise;
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.step, 'rejected');
    assert.deepEqual(await credStore.getPcCredential(qr.pcId), { ok: false, reason: 'missing' });
    assert.equal((await pcStore.loadSavedPcs()).length, 0);
  }
});
