"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const node_crypto_1 = __importDefault(require("node:crypto"));
const qrParser_1 = require("../src/services/qrParser");
const cryptoHmac_1 = require("../src/services/cryptoHmac");
const secureCredentialStore_1 = require("../src/services/secureCredentialStore");
const savedPcsStore_1 = require("../src/services/savedPcsStore");
const pairingService_1 = require("../src/services/pairingService");
const makeMemoryAsyncStorage = () => {
    const map = new Map();
    return {
        async getItem(key) {
            return map.has(key) ? map.get(key) : null;
        },
        async setItem(key, value) {
            map.set(key, value);
        },
        async removeItem(key) {
            map.delete(key);
        },
        dump: () => map
    };
};
const makeMemorySecureStore = (opts) => {
    const map = new Map();
    return {
        async getItemAsync(key) {
            if (opts?.throwOnRead)
                throw new Error('Keychain locked');
            return map.has(key) ? map.get(key) : null;
        },
        async setItemAsync(key, value) {
            map.set(key, value);
        },
        async deleteItemAsync(key) {
            map.delete(key);
        }
    };
};
const sampleQr = (overrides) => ({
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
class MockSocket {
    readyState = 1;
    sent = [];
    closedWith = null;
    onopen = null;
    onmessage = null;
    onerror = null;
    onclose = null;
    send(data) {
        this.sent.push(data);
    }
    close(code, reason) {
        this.readyState = 3;
        this.closedWith = { code, reason };
    }
    emitOpen() {
        this.onopen?.({});
    }
    emitMessage(payload) {
        void this.onmessage?.({ data: JSON.stringify(payload) });
    }
}
(0, node_test_1.default)('parsePairingQr validates v2 URIs and rejects legacy/expired payloads', () => {
    const now = 1_700_000_000_000;
    const validUri = `tapbridge://pair?v=2&ip=192.168.1.25&port=5050&tls=1&pcId=pc-1&pcName=MyPC` +
        `&fp=aa:bb:cc:dd&sid=sess-1&chal=chal-1&exp=${now + 120_000}`;
    const valid = (0, qrParser_1.parsePairingQr)(validUri, now);
    strict_1.default.equal(valid.ok, true);
    if (valid.ok) {
        strict_1.default.equal(valid.payload.ip, '192.168.1.25');
        strict_1.default.equal(valid.payload.port, 5050);
        strict_1.default.equal(valid.payload.useTls, true);
        strict_1.default.equal(valid.payload.certFingerprint, 'AA:BB:CC:DD');
    }
    const legacyJson = (0, qrParser_1.parsePairingQr)(JSON.stringify({ ip: '192.168.1.10', port: 5050, token: 'legacy-secret' }), now);
    strict_1.default.equal(legacyJson.ok, false);
    if (!legacyJson.ok)
        strict_1.default.equal(legacyJson.code, 'legacy_token');
    const legacyUri = (0, qrParser_1.parsePairingQr)('tapbridge://pair?ip=192.168.1.10&token=secret', now);
    strict_1.default.equal(legacyUri.ok, false);
    if (!legacyUri.ok)
        strict_1.default.equal(legacyUri.code, 'legacy_token');
    const v1 = (0, qrParser_1.parsePairingQr)(validUri.replace('v=2', 'v=1'), now);
    strict_1.default.equal(v1.ok, false);
    if (!v1.ok)
        strict_1.default.equal(v1.code, 'unsupported_version');
    const expired = (0, qrParser_1.parsePairingQr)(validUri.replace(String(now + 120_000), String(now - 1000)), now);
    strict_1.default.equal(expired.ok, false);
    if (!expired.ok)
        strict_1.default.equal(expired.code, 'expired');
    const invalid = (0, qrParser_1.parsePairingQr)('tapbridge://pair?v=2&ip=127.0.0.1&port=99999', now);
    strict_1.default.equal(invalid.ok, false);
});
(0, node_test_1.default)('hmacSha256Hex matches Node crypto createHmac across short, long, and UTF-8 inputs', () => {
    const vectors = [
        ['short-key', 'nonce-1|dev-1|AA:BB:CC'],
        ['k'.repeat(90), 'long-key-exceeding-block-size-payload'],
        ['unicode-key-🔑', 'TapBridge-🚀-UTF8-payload']
    ];
    for (const [key, msg] of vectors) {
        const expected = node_crypto_1.default.createHmac('sha256', key).update(msg).digest('hex');
        strict_1.default.equal((0, cryptoHmac_1.hmacSha256Hex)(key, msg), expected);
    }
});
(0, node_test_1.default)('secureCredentialStore handles save/read/delete, corruption, and unavailability', async () => {
    const backend = makeMemorySecureStore();
    const store = (0, secureCredentialStore_1.createSecureCredentialStore)(backend);
    const missing = await store.getPcCredential('pc-1');
    strict_1.default.deepEqual(missing, { ok: false, reason: 'missing' });
    await store.savePcCredential('pc-1', {
        credential: 'cred-secret-xyz',
        certFingerprint: 'AA:BB:CC',
        deviceId: 'dev-1'
    });
    const okRes = await store.getPcCredential('pc-1');
    strict_1.default.equal(okRes.ok, true);
    if (okRes.ok) {
        strict_1.default.equal(okRes.secrets.credential, 'cred-secret-xyz');
    }
    await backend.setItemAsync('tapbridge_cred_pc-1', JSON.stringify({ deviceId: 'dev-1' }));
    const corrupted = await store.getPcCredential('pc-1');
    strict_1.default.deepEqual(corrupted, { ok: false, reason: 'corrupted' });
    await store.deletePcCredential('pc-1');
    strict_1.default.deepEqual(await store.getPcCredential('pc-1'), { ok: false, reason: 'missing' });
    const fp1 = await store.getOrCreateDeviceFingerprint();
    const fp2 = await store.getOrCreateDeviceFingerprint();
    strict_1.default.equal(fp1, fp2);
    strict_1.default.ok(fp1.startsWith('mob_'));
    const lockedStore = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore({ throwOnRead: true }));
    strict_1.default.deepEqual(await lockedStore.getPcCredential('pc-1'), {
        ok: false,
        reason: 'unavailable'
    });
});
(0, node_test_1.default)('savedPcsStore purges legacy token storage and separates secrets from AsyncStorage', async () => {
    const asyncBackend = makeMemoryAsyncStorage();
    const credBackend = makeMemorySecureStore();
    const credStore = (0, secureCredentialStore_1.createSecureCredentialStore)(credBackend);
    const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(asyncBackend, credStore);
    await asyncBackend.setItem(savedPcsStore_1.LEGACY_CONNECTION_STORAGE_KEY, JSON.stringify({ host: '192.168.1.15', port: 5050, token: 'old-shared-token' }));
    const migration = await pcStore.migrateLegacyConnectionStorage();
    strict_1.default.deepEqual(migration, { migrated: true, legacyHost: '192.168.1.15', legacyPort: 5050 });
    strict_1.default.equal(await asyncBackend.getItem(savedPcsStore_1.LEGACY_CONNECTION_STORAGE_KEY), null);
    strict_1.default.deepEqual(await pcStore.migrateLegacyConnectionStorage(), { migrated: false });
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
    const storedMetadataRaw = await asyncBackend.getItem(savedPcsStore_1.SAVED_PCS_STORAGE_KEY);
    strict_1.default.notEqual(storedMetadataRaw, null);
    strict_1.default.equal((storedMetadataRaw ?? '').includes('TOP_SECRET_CREDENTIAL'), false);
    const remaining = await pcStore.forgetPc('pc-1');
    strict_1.default.equal(remaining.length, 0);
    strict_1.default.equal(await pcStore.getActivePcId(), null);
    strict_1.default.deepEqual(await credStore.getPcCredential('pc-1'), { ok: false, reason: 'missing' });
});
(0, node_test_1.default)('startPairingWithPc verifies cert fingerprint, handles approval, and blocks mismatches/rejections', async () => {
    // 1. Happy path
    {
        const asyncBackend = makeMemoryAsyncStorage();
        const credStore = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore());
        const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(asyncBackend, credStore);
        const socket = new MockSocket();
        const steps = [];
        const qr = sampleQr();
        const handle = (0, pairingService_1.startPairingWithPc)({
            qr,
            deviceName: 'Pixel Test',
            devicePlatform: 'android',
            onStep: (s) => steps.push(s)
        }, {
            createWebSocket: (url) => {
                strict_1.default.equal(url, 'wss://192.168.1.42:5050');
                return socket;
            },
            credStore,
            pcStore
        });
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
        strict_1.default.equal(socket.sent.length, 1);
        const reqMsg = JSON.parse(socket.sent[0]);
        strict_1.default.equal(reqMsg.type, 'pairing.request');
        strict_1.default.equal(reqMsg.payload.sessionId, qr.sessionId);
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
        strict_1.default.equal(result.ok, true);
        strict_1.default.ok(steps.includes('waiting_approval'));
        strict_1.default.ok(steps.includes('completed'));
        const storedCred = await credStore.getPcCredential(qr.pcId);
        strict_1.default.equal(storedCred.ok, true);
        if (storedCred.ok) {
            strict_1.default.equal(storedCred.secrets.credential, 'paired-secret-123');
            strict_1.default.equal(storedCred.secrets.deviceId, 'dev-paired-1');
        }
        const savedList = await pcStore.loadSavedPcs();
        strict_1.default.equal(savedList.length, 1);
        strict_1.default.equal(savedList[0].deviceId, 'dev-paired-1');
    }
    // 2. Certificate mismatch fails closed without sending pairing.request
    {
        const asyncBackend = makeMemoryAsyncStorage();
        const credStore = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore());
        const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(asyncBackend, credStore);
        const socket = new MockSocket();
        const qr = sampleQr();
        const handle = (0, pairingService_1.startPairingWithPc)({ qr, deviceName: 'Pixel', devicePlatform: 'android' }, { createWebSocket: () => socket, credStore, pcStore });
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
        strict_1.default.equal(res.ok, false);
        if (!res.ok) {
            strict_1.default.equal(res.step, 'failed');
            strict_1.default.match(res.message, /fingerprint/i);
        }
        strict_1.default.equal(socket.sent.length, 0);
    }
    // 3. TLS downgrade blocked
    {
        const credStore = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore());
        const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(makeMemoryAsyncStorage(), credStore);
        const socket = new MockSocket();
        const qr = sampleQr({ useTls: true });
        const handle = (0, pairingService_1.startPairingWithPc)({ qr, deviceName: 'Pixel', devicePlatform: 'android' }, { createWebSocket: () => socket, credStore, pcStore });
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
        strict_1.default.equal(res.ok, false);
        strict_1.default.equal(socket.sent.length, 0);
    }
    // 4. Rejection saves zero secrets
    {
        const asyncBackend = makeMemoryAsyncStorage();
        const credStore = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore());
        const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(asyncBackend, credStore);
        const socket = new MockSocket();
        const qr = sampleQr();
        const handle = (0, pairingService_1.startPairingWithPc)({ qr, deviceName: 'Pixel', devicePlatform: 'android' }, { createWebSocket: () => socket, credStore, pcStore });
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
        strict_1.default.equal(res.ok, false);
        if (!res.ok)
            strict_1.default.equal(res.step, 'rejected');
        strict_1.default.deepEqual(await credStore.getPcCredential(qr.pcId), { ok: false, reason: 'missing' });
        strict_1.default.equal((await pcStore.loadSavedPcs()).length, 0);
    }
});
