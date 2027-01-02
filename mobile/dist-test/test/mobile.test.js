"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const node_crypto_1 = __importDefault(require("node:crypto"));
const qrParser_1 = require("../src/services/qrParser");
const pcTrust_1 = require("../src/services/pcTrust");
const cryptoHmac_1 = require("../src/services/cryptoHmac");
const secureCredentialStore_1 = require("../src/services/secureCredentialStore");
const savedPcsStore_1 = require("../src/services/savedPcsStore");
const pairingService_1 = require("../src/services/pairingService");
const reconnectPolicy_1 = require("../src/services/reconnectPolicy");
const secureWebSocket_1 = require("../src/services/secureWebSocket");
const launcherCategories_1 = require("../src/services/launcherCategories");
const appPickerList_1 = require("../src/services/appPickerList");
const fingerprint_1 = require("../src/services/fingerprint");
const relativeTime_1 = require("../src/services/relativeTime");
const SAMPLE_SPKI_PIN = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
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
class MockSecureSocket {
    sent = [];
    closed = false;
    open = false;
    closedWith = null;
    openCb = null;
    messageCb = null;
    errorCb = null;
    closeCb = null;
    connect() { }
    send(data) {
        if (!this.open || this.closed)
            return false;
        this.sent.push(data);
        return true;
    }
    close(code, reason) {
        this.open = false;
        this.closed = true;
        this.closedWith = { code, reason };
    }
    isConnected() {
        return this.open && !this.closed;
    }
    onOpen(cb) {
        this.openCb = cb;
    }
    onMessage(cb) {
        this.messageCb = cb;
    }
    onError(cb) {
        this.errorCb = cb;
    }
    onClose(cb) {
        this.closeCb = cb;
    }
    emitOpen() {
        this.open = true;
        this.openCb?.();
    }
    emitMessage(payload) {
        this.messageCb?.(JSON.stringify(payload));
    }
    emitError(err) {
        this.open = false;
        this.errorCb?.(err);
        this.closeCb?.(1006, err.message);
    }
}
(0, node_test_1.default)('parsePairingQr validates v3 SPKI URIs and rejects legacy, tampered, or insecure payloads', () => {
    const now = 1_700_000_000_000;
    const encodedPin = encodeURIComponent(SAMPLE_SPKI_PIN);
    const validUri = `tapbridge://pair?v=3&ip=192.168.1.25&port=5050&tls=1&pcId=pc-1&pcName=MyPC` +
        `&pinAlg=spki-sha256&pin=${encodedPin}&fp=aa:bb:cc:dd&sid=sess-1&chal=chal-1&exp=${now + 120_000}`;
    const valid = (0, qrParser_1.parsePairingQr)(validUri, now);
    strict_1.default.equal(valid.ok, true);
    if (valid.ok) {
        strict_1.default.equal(valid.payload.protocolVersion, 3);
        strict_1.default.equal(valid.payload.pinFormat, 'spki-sha256');
        strict_1.default.equal(valid.payload.spkiPin, SAMPLE_SPKI_PIN);
        strict_1.default.equal(valid.payload.certFingerprint, 'AA:BB:CC:DD');
    }
    // Legacy JSON rejected
    const legacyJson = (0, qrParser_1.parsePairingQr)(JSON.stringify({ ip: '192.168.1.10', port: 5050, token: 'legacy-secret' }), now);
    strict_1.default.equal(legacyJson.ok, false);
    if (!legacyJson.ok)
        strict_1.default.equal(legacyJson.code, 'legacy_token');
    // Legacy v2 rejected (requires v3 SPKI pinning)
    const v2 = (0, qrParser_1.parsePairingQr)(validUri.replace('v=3', 'v=2'), now);
    strict_1.default.equal(v2.ok, false);
    if (!v2.ok)
        strict_1.default.equal(v2.code, 'unsupported_version');
    // Unsupported pin algorithm rejected
    const badAlg = (0, qrParser_1.parsePairingQr)(validUri.replace('pinAlg=spki-sha256', 'pinAlg=der-sha256'), now);
    strict_1.default.equal(badAlg.ok, false);
    if (!badAlg.ok)
        strict_1.default.equal(badAlg.code, 'unsupported_pin_format');
    // Invalid / truncated SPKI pin rejected
    const badPin = (0, qrParser_1.parsePairingQr)(validUri.replace(encodedPin, 'invalid-pin'), now);
    strict_1.default.equal(badPin.ok, false);
    // Expired rejected
    const expired = (0, qrParser_1.parsePairingQr)(validUri.replace(String(now + 120_000), String(now - 1000)), now);
    strict_1.default.equal(expired.ok, false);
    if (!expired.ok)
        strict_1.default.equal(expired.code, 'expired');
    // Authority injection rejected
    const authInject = (0, qrParser_1.parsePairingQr)(validUri.replace('ip=192.168.1.25', 'ip=evil@192.168.1.25'), now);
    strict_1.default.equal(authInject.ok, false);
    // Plaintext ws:// rejected when disallowed
    const prodPlaintext = (0, qrParser_1.parsePairingQr)(validUri.replace('tls=1', 'tls=0'), now, {
        allowInsecureDevWs: false
    });
    strict_1.default.equal(prodPlaintext.ok, false);
});
(0, node_test_1.default)('createSecureWebSocketClient fails closed when native module unavailable or pin invalid', async () => {
    // Missing/unavailable native module in Node/Expo Go must fail closed (never fall back to JS WebSocket).
    const errs = [];
    const client = (0, secureWebSocket_1.createSecureWebSocketClient)({
        url: 'wss://192.168.1.42:5050',
        expectedPin: SAMPLE_SPKI_PIN,
        pinFormat: 'spki-sha256'
    });
    client.onError((e) => errs.push(e));
    client.connect();
    await new Promise((r) => setTimeout(r, 15));
    strict_1.default.equal(errs.length, 1);
    strict_1.default.equal(errs[0].code, 'TLS_UNSUPPORTED');
    strict_1.default.equal(client.send('hello'), false);
    // Invalid pin rejected with CERTIFICATE_INVALID
    const badPinErrs = [];
    const badPinClient = (0, secureWebSocket_1.createSecureWebSocketClient)({
        url: 'wss://192.168.1.42:5050',
        expectedPin: 'bad-pin',
        pinFormat: 'spki-sha256'
    });
    badPinClient.onError((e) => badPinErrs.push(e));
    badPinClient.connect();
    await new Promise((r) => setTimeout(r, 15));
    strict_1.default.equal(badPinErrs[0]?.code, 'CERTIFICATE_INVALID');
    // Plaintext ws:// without allowInsecureDevWs fails closed with TLS_UNSUPPORTED
    const plainErrs = [];
    const plainClient = (0, secureWebSocket_1.createSecureWebSocketClient)({
        url: 'ws://192.168.1.42:5050',
        expectedPin: SAMPLE_SPKI_PIN,
        allowInsecureDevWs: false
    });
    plainClient.onError((e) => plainErrs.push(e));
    plainClient.connect();
    await new Promise((r) => setTimeout(r, 15));
    strict_1.default.equal(plainErrs[0]?.code, 'TLS_UNSUPPORTED');
});
(0, node_test_1.default)('hmacSha256Hex matches Node crypto createHmac across short, long, and UTF-8 inputs', () => {
    const vectors = [
        ['short-key', 'nonce-1|dev-1|pin-base64'],
        ['k'.repeat(90), 'long-key-exceeding-block-size-payload'],
        ['unicode-key-🔑', 'TapBridge-🚀-UTF8-payload']
    ];
    for (const [key, msg] of vectors) {
        const expected = node_crypto_1.default.createHmac('sha256', key).update(msg).digest('hex');
        strict_1.default.equal((0, cryptoHmac_1.hmacSha256Hex)(key, msg), expected);
    }
});
(0, node_test_1.default)('secureCredentialStore handles v3 SPKI save/read/delete, legacy unpinned detection, corruption, and unavailability', async () => {
    const backend = makeMemorySecureStore();
    const store = (0, secureCredentialStore_1.createSecureCredentialStore)(backend);
    strict_1.default.deepEqual(await store.getPcCredential('pc-1'), { ok: false, reason: 'missing' });
    await store.savePcCredential('pc-1', {
        credential: 'cred-secret-xyz',
        pinFormat: 'spki-sha256',
        spkiPin: SAMPLE_SPKI_PIN,
        certFingerprint: 'AA:BB:CC',
        deviceId: 'dev-1'
    });
    const okRes = await store.getPcCredential('pc-1');
    strict_1.default.equal(okRes.ok, true);
    if (okRes.ok) {
        strict_1.default.equal(okRes.secrets.credential, 'cred-secret-xyz');
        strict_1.default.equal(okRes.secrets.spkiPin, SAMPLE_SPKI_PIN);
    }
    // Legacy credential missing spkiPin returns legacy_unpinned
    await backend.setItemAsync('tapbridge_cred_pc-1', JSON.stringify({ credential: 'x', certFingerprint: 'AA', deviceId: 'dev-1' }));
    strict_1.default.deepEqual(await store.getPcCredential('pc-1'), { ok: false, reason: 'legacy_unpinned' });
    await backend.setItemAsync('tapbridge_cred_pc-1', JSON.stringify({ deviceId: 'dev-1' }));
    strict_1.default.deepEqual(await store.getPcCredential('pc-1'), { ok: false, reason: 'corrupted' });
    await store.deletePcCredential('pc-1');
    strict_1.default.deepEqual(await store.getPcCredential('pc-1'), { ok: false, reason: 'missing' });
    const lockedStore = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore({ throwOnRead: true }));
    strict_1.default.deepEqual(await lockedStore.getPcCredential('pc-1'), {
        ok: false,
        reason: 'unavailable'
    });
});
(0, node_test_1.default)('a failed read never lets a change overwrite the saved PCs', async () => {
    const memory = makeMemoryAsyncStorage();
    const writes = [];
    let failReads = false;
    let failWrites = false;
    const storage = {
        getItem: async (key) => {
            if (failReads)
                throw new Error('storage unavailable');
            return memory.getItem(key);
        },
        setItem: async (key, value) => {
            if (failWrites)
                throw new Error('write failed');
            writes.push(key);
            return memory.setItem(key, value);
        },
        removeItem: (key) => memory.removeItem(key)
    };
    const deleted = [];
    const store = (0, savedPcsStore_1.createSavedPcsStore)(storage, {
        deletePcCredential: async (pcId) => {
            deleted.push(pcId);
        }
    });
    const record = (pcId) => ({
        pcId,
        pcName: pcId,
        ip: '192.168.1.15',
        port: 5050,
        useTls: true,
        pinFormat: 'spki-sha256',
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
    const failsWith = async (run) => {
        try {
            await run();
            return false;
        }
        catch {
            return true;
        }
    };
    strict_1.default.equal(await failsWith(() => store.savePcRecord(record('pc-3'))), true);
    strict_1.default.equal(await failsWith(() => store.updateSavedPc('pc-1', { pcName: 'New' })), true);
    strict_1.default.equal(await failsWith(() => store.removeSavedPcRecord('pc-1')), true);
    strict_1.default.equal(await failsWith(() => store.forgetPc('pc-1')), true);
    strict_1.default.equal(writes.length, writesBefore, 'nothing was written');
    strict_1.default.deepEqual(deleted, [], 'no credential was deleted');
    strict_1.default.deepEqual(await store.loadSavedPcs(), [], 'display falls back to an empty list');
    // A failed write also leaves the PC and its credential untouched.
    failReads = false;
    failWrites = true;
    strict_1.default.equal(await failsWith(() => store.forgetPc('pc-1')), true);
    strict_1.default.deepEqual(deleted, [], 'no credential was deleted after a failed write');
    failWrites = false;
    strict_1.default.deepEqual((await store.loadSavedPcs()).map((item) => item.pcId).sort(), ['pc-1', 'pc-2']);
    const afterForget = await store.forgetPc('pc-1');
    strict_1.default.deepEqual(afterForget.map((item) => item.pcId), ['pc-2']);
    strict_1.default.deepEqual(deleted, ['pc-1']);
});
const failsToLoad = async (store) => {
    try {
        await store.getOrCreateDeviceFingerprint();
        return false;
    }
    catch {
        return true;
    }
};
(0, node_test_1.default)('device fingerprint is stable and fails instead of returning a throwaway ID', async () => {
    const backend = makeMemorySecureStore();
    const store = (0, secureCredentialStore_1.createSecureCredentialStore)(backend);
    const first = await store.getOrCreateDeviceFingerprint();
    strict_1.default.match(first, /^mob_[0-9a-f]{32}$/);
    strict_1.default.equal(await store.getOrCreateDeviceFingerprint(), first);
    const unreadable = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore({ throwOnRead: true }));
    strict_1.default.equal(await failsToLoad(unreadable), true);
    const base = makeMemorySecureStore();
    const unwritable = (0, secureCredentialStore_1.createSecureCredentialStore)({
        ...base,
        setItemAsync: async () => {
            throw new Error('Keychain write failed');
        }
    });
    strict_1.default.equal(await failsToLoad(unwritable), true);
});
(0, node_test_1.default)('findSupersededPcs flags only other PC IDs at the same address', () => {
    const rec = (pcId, ip, port) => ({
        pcId,
        pcName: pcId,
        ip,
        port,
        useTls: true,
        pinFormat: 'spki-sha256',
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
    const found = (0, savedPcsStore_1.findSupersededPcs)(saved, { pcId: 'pc-new', ip: '192.168.1.15', port: 5050 });
    strict_1.default.deepEqual(found.map((item) => item.pcId), ['pc-old']);
    strict_1.default.deepEqual((0, savedPcsStore_1.findSupersededPcs)([], { pcId: 'pc-new', ip: '1.1.1.1', port: 1 }), []);
});
(0, node_test_1.default)('removeSupersededPcs keeps what was not removed when a removal fails', async () => {
    const rec = (pcId) => ({
        pcId,
        pcName: pcId,
        ip: '192.168.1.15',
        port: 5050,
        useTls: true,
        pinFormat: 'spki-sha256',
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
        forgetPc: async (pcId) => {
            if (pcId === 'pc-old-2')
                throw new Error('storage failed');
            return current.filter((item) => item.pcId !== pcId);
        }
    };
    const failed = await (0, savedPcsStore_1.removeSupersededPcs)(current, [rec('pc-old-1'), rec('pc-old-2')], store);
    strict_1.default.equal(failed.ok, false);
    strict_1.default.deepEqual(failed.saved.map((item) => item.pcId), ['pc-new', 'pc-old-2']);
    const done = await (0, savedPcsStore_1.removeSupersededPcs)([rec('pc-new'), rec('pc-old-1')], [rec('pc-old-1')], store);
    strict_1.default.equal(done.ok, true);
    strict_1.default.deepEqual(done.saved.map((item) => item.pcId), ['pc-new']);
});
(0, node_test_1.default)('cancelling while the device ID loads does not report a late failure', async () => {
    const memory = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore());
    const credStore = {
        savePcCredential: memory.savePcCredential,
        getOrCreateDeviceFingerprint: async () => {
            await new Promise((r) => setTimeout(r, 30));
            throw new Error('Keychain locked');
        }
    };
    const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(makeMemoryAsyncStorage(), memory);
    const socket = new MockSecureSocket();
    const steps = [];
    const handle = (0, pairingService_1.startPairingWithPc)({
        qr: codeModeQr(),
        code: 'K7M39QXP',
        deviceName: 'Pixel',
        devicePlatform: 'android',
        onStep: (s) => steps.push(s)
    }, {
        probePin: async () => ({ ok: true, spkiPin: SAMPLE_SPKI_PIN }),
        createSocket: () => socket,
        credStore,
        pcStore
    });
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
    strict_1.default.equal(steps.includes('failed'), false);
});
(0, node_test_1.default)('savedPcsStore purges legacy token storage and separates secrets from AsyncStorage', async () => {
    const asyncBackend = makeMemoryAsyncStorage();
    const credBackend = makeMemorySecureStore();
    const credStore = (0, secureCredentialStore_1.createSecureCredentialStore)(credBackend);
    const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(asyncBackend, credStore);
    await asyncBackend.setItem(savedPcsStore_1.LEGACY_CONNECTION_STORAGE_KEY, JSON.stringify({ host: '192.168.1.15', port: 5050, token: 'old-shared-token' }));
    const migration = await pcStore.migrateLegacyConnectionStorage();
    strict_1.default.deepEqual(migration, { migrated: true, legacyHost: '192.168.1.15', legacyPort: 5050 });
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
    const storedMetadataRaw = await asyncBackend.getItem(savedPcsStore_1.SAVED_PCS_STORAGE_KEY);
    strict_1.default.notEqual(storedMetadataRaw, null);
    strict_1.default.equal((storedMetadataRaw ?? '').includes('TOP_SECRET_CREDENTIAL'), false);
    const remaining = await pcStore.forgetPc('pc-1');
    strict_1.default.equal(remaining.length, 0);
    strict_1.default.equal(await pcStore.getActivePcId(), null);
});
(0, node_test_1.default)('startPairingWithPc enforces native TLS verification before sending credentials and blocks negative TLS attacks', async () => {
    // 1. Happy path with verified TLS + SPKI pin
    {
        const asyncBackend = makeMemoryAsyncStorage();
        const credStore = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore());
        const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(asyncBackend, credStore);
        const socket = new MockSecureSocket();
        const steps = [];
        const qr = sampleQr();
        const handle = (0, pairingService_1.startPairingWithPc)({
            qr,
            deviceName: 'Pixel Test',
            devicePlatform: 'android',
            onStep: (s) => steps.push(s)
        }, {
            createSocket: (opts) => {
                strict_1.default.equal(opts.url, 'wss://192.168.1.42:5050');
                strict_1.default.equal(opts.expectedPin, qr.spkiPin);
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
                spkiPin: qr.spkiPin,
                pinFormat: 'spki-sha256',
                protocolVersion: 3,
                transport: 'wss'
            }
        });
        await new Promise((r) => setTimeout(r, 10));
        strict_1.default.equal(socket.sent.length, 1);
        const reqMsg = JSON.parse(socket.sent[0]);
        strict_1.default.equal(reqMsg.type, 'pairing.request');
        strict_1.default.equal(reqMsg.payload.protocolVersion, 3);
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
        strict_1.default.equal(result.ok, true);
        strict_1.default.ok(steps.includes('verifying_certificate'));
        strict_1.default.ok(steps.includes('waiting_approval'));
        strict_1.default.ok(steps.includes('completed'));
        const saved = await pcStore.loadSavedPcs();
        strict_1.default.equal(saved[0]?.spkiPin, qr.spkiPin);
        strict_1.default.ok(typeof saved[0]?.lastVerifiedAt === 'number');
    }
    // 2. Native TLS handshake errors block before any credentials/pairing messages are sent
    for (const code of [
        'CERTIFICATE_PIN_MISMATCH',
        'CERTIFICATE_EXPIRED',
        'HOSTNAME_MISMATCH'
    ]) {
        const credStore = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore());
        const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(makeMemoryAsyncStorage(), credStore);
        const socket = new MockSecureSocket();
        const qr = sampleQr();
        const handle = (0, pairingService_1.startPairingWithPc)({ qr, deviceName: 'Pixel', devicePlatform: 'android' }, { createSocket: () => socket, credStore, pcStore });
        socket.emitError({ code, message: `Native error: ${code}` });
        const res = await handle.promise;
        strict_1.default.equal(res.ok, false);
        if (!res.ok) {
            strict_1.default.equal(res.errorCode, code);
        }
        strict_1.default.equal(socket.sent.length, 0);
        strict_1.default.equal((await pcStore.loadSavedPcs()).length, 0);
    }
    // 3. Message arriving without prior native onOpen verification is rejected immediately
    {
        const credStore = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore());
        const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(makeMemoryAsyncStorage(), credStore);
        const socket = new MockSecureSocket();
        const qr = sampleQr();
        const handle = (0, pairingService_1.startPairingWithPc)({ qr, deviceName: 'Pixel', devicePlatform: 'android' }, { createSocket: () => socket, credStore, pcStore });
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
        strict_1.default.equal(res.ok, false);
        if (!res.ok)
            strict_1.default.equal(res.errorCode, 'TLS_HANDSHAKE_FAILED');
        strict_1.default.equal(socket.sent.length, 0);
    }
    // 4. Server spoofed connection.status with wrong SPKI pin is blocked before sending pairing request
    {
        const credStore = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore());
        const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(makeMemoryAsyncStorage(), credStore);
        const socket = new MockSecureSocket();
        const qr = sampleQr();
        const handle = (0, pairingService_1.startPairingWithPc)({ qr, deviceName: 'Pixel', devicePlatform: 'android' }, { createSocket: () => socket, credStore, pcStore });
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
        strict_1.default.equal(res.ok, false);
        if (!res.ok)
            strict_1.default.equal(res.errorCode, 'CERTIFICATE_PIN_MISMATCH');
        strict_1.default.equal(socket.sent.length, 0);
    }
});
(0, node_test_1.default)('formatWebSocketUrl brackets IPv6 literals and NativePinnedWebSocketClient cleans listeners on error', async () => {
    strict_1.default.equal((0, secureWebSocket_1.formatWebSocketUrl)('wss', '192.168.1.10', 8443), 'wss://192.168.1.10:8443');
    strict_1.default.equal((0, secureWebSocket_1.formatWebSocketUrl)('wss', 'fd00::12', 8443), 'wss://[fd00::12]:8443');
    strict_1.default.equal((0, secureWebSocket_1.formatWebSocketUrl)('wss', '[::1]', 8443), 'wss://[::1]:8443');
    const listeners = new Map();
    let removedCount = 0;
    (0, secureWebSocket_1.setNativeTlsWsModuleForTest)({
        probeCertificate: () => { },
        connect: (connectionId) => {
            queueMicrotask(() => {
                for (const fn of listeners.get('onError') ?? []) {
                    fn({ connectionId, code: 'CERTIFICATE_PIN_MISMATCH', message: 'pin mismatch' });
                }
            });
        },
        send: () => false,
        close: () => { },
        addListener: (event, listener) => {
            const set = listeners.get(event) ?? new Set();
            const wrapped = listener;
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
        const client = (0, secureWebSocket_1.createSecureWebSocketClient)({
            url: 'wss://[fd00::12]:8443',
            expectedPin: SAMPLE_SPKI_PIN,
            pinFormat: 'spki-sha256'
        });
        const errors = [];
        let closedCount = 0;
        client.onError((e) => errors.push(e));
        client.onClose(() => {
            closedCount += 1;
        });
        client.connect();
        await new Promise((r) => setTimeout(r, 85));
        strict_1.default.equal(errors[0]?.code, 'CERTIFICATE_PIN_MISMATCH');
        strict_1.default.equal(closedCount, 1);
        strict_1.default.equal(removedCount, 4);
    }
    finally {
        (0, secureWebSocket_1.setNativeTlsWsModuleForTest)(null);
    }
});
(0, node_test_1.default)('reconnectDelayMs doubles per attempt and caps at the maximum', () => {
    strict_1.default.equal((0, reconnectPolicy_1.reconnectDelayMs)(0), 1_000);
    strict_1.default.equal((0, reconnectPolicy_1.reconnectDelayMs)(1), 2_000);
    strict_1.default.equal((0, reconnectPolicy_1.reconnectDelayMs)(3), 8_000);
    strict_1.default.equal((0, reconnectPolicy_1.reconnectDelayMs)(20), reconnectPolicy_1.RECONNECT_MAX_DELAY_MS);
});
(0, node_test_1.default)('reconnectDelayMs treats invalid attempts as the first attempt', () => {
    strict_1.default.equal((0, reconnectPolicy_1.reconnectDelayMs)(-4), 1_000);
    strict_1.default.equal((0, reconnectPolicy_1.reconnectDelayMs)(Number.NaN), 1_000);
});
(0, node_test_1.default)('automatic reconnects stop after the attempt limit', () => {
    const delays = [];
    let attempt = 0;
    for (;;) {
        const delay = (0, reconnectPolicy_1.nextReconnectDelayMs)(attempt);
        if (delay === null)
            break;
        delays.push(delay);
        attempt += 1;
        strict_1.default.ok(attempt <= 100, 'reconnects must be bounded');
    }
    strict_1.default.deepEqual(delays, [1_000, 2_000, 4_000]);
    strict_1.default.equal(attempt, reconnectPolicy_1.MAX_RECONNECT_ATTEMPTS);
    strict_1.default.equal((0, reconnectPolicy_1.nextReconnectDelayMs)(reconnectPolicy_1.MAX_RECONNECT_ATTEMPTS + 5), null);
});
(0, node_test_1.default)('a reset attempt count gets the full set of reconnects again', () => {
    strict_1.default.equal((0, reconnectPolicy_1.nextReconnectDelayMs)(reconnectPolicy_1.MAX_RECONNECT_ATTEMPTS), null);
    strict_1.default.equal((0, reconnectPolicy_1.nextReconnectDelayMs)(0), 1_000);
});
(0, node_test_1.default)('shouldResumeOnForeground only fires on a background-to-active change while unauthenticated', () => {
    const base = {
        appState: 'active',
        previousAppState: 'background',
        wantsConnection: true,
        authenticated: false
    };
    strict_1.default.equal((0, reconnectPolicy_1.shouldResumeOnForeground)(base), true);
    strict_1.default.equal((0, reconnectPolicy_1.shouldResumeOnForeground)({ ...base, previousAppState: 'active' }), false);
    strict_1.default.equal((0, reconnectPolicy_1.shouldResumeOnForeground)({ ...base, appState: 'background' }), false);
    strict_1.default.equal((0, reconnectPolicy_1.shouldResumeOnForeground)({ ...base, wantsConnection: false }), false);
    strict_1.default.equal((0, reconnectPolicy_1.shouldResumeOnForeground)({ ...base, authenticated: true }), false);
});
const makeItem = (id, category) => ({
    id,
    name: id,
    kind: 'app',
    target: id,
    icon: { set: 'Ionicons', name: 'apps', color: '#fff' },
    category
});
(0, node_test_1.default)('items without a category belong to Work', () => {
    strict_1.default.equal((0, launcherCategories_1.itemCategory)(makeItem('a')), 'work');
    strict_1.default.equal((0, launcherCategories_1.itemCategory)({ ...makeItem('a'), category: 'bogus' }), 'work');
    strict_1.default.deepEqual((0, launcherCategories_1.filterByCategory)([makeItem('a'), makeItem('b', 'games')], 'work').map((i) => i.id), ['a']);
});
(0, node_test_1.default)('reordering one category keeps other categories in place', () => {
    const all = [
        makeItem('w1', 'work'),
        makeItem('g1', 'games'),
        makeItem('w2', 'work'),
        makeItem('m1', 'media')
    ];
    const merged = (0, launcherCategories_1.mergeCategoryOrder)(all, [all[2], all[0]], 'work');
    strict_1.default.deepEqual(merged.map((i) => i.id), ['w2', 'g1', 'w1', 'm1']);
});
(0, node_test_1.default)('search matches name or target across categories and ignores case', () => {
    const all = [
        { ...makeItem('Chrome', 'work'), target: '/usr/bin/chrome' },
        { ...makeItem('Spotify', 'media'), target: 'spotify' }
    ];
    strict_1.default.deepEqual((0, launcherCategories_1.searchItems)(all, ' SPOT ').map((i) => i.id), ['Spotify']);
    strict_1.default.deepEqual((0, launcherCategories_1.searchItems)(all, 'bin/chr').map((i) => i.id), ['Chrome']);
    strict_1.default.equal((0, launcherCategories_1.searchItems)(all, '   ').length, 2);
    strict_1.default.equal((0, launcherCategories_1.searchItems)(all, 'zzz').length, 0);
});
const pickerApps = [
    { id: 'z', name: 'Zoom', target: 'zoom' },
    { id: 'a', name: 'arc', target: '/opt/arc' },
    { id: '1', name: '1Password', target: 'op' },
    { id: 'c', name: 'Chrome', target: 'chrome' }
];
(0, node_test_1.default)('app picker groups apps alphabetically with a hash group last', () => {
    const rows = (0, appPickerList_1.buildAppRows)(pickerApps);
    strict_1.default.deepEqual(rows.map((r) => (r.kind === 'header' ? r.letter : r.app.id)), ['A', 'a', 'C', 'c', 'Z', 'z', '#', '1']);
});
(0, node_test_1.default)('app picker filters by query, running and added state', () => {
    const added = new Set(['c']);
    const running = new Set(['z', 'c']);
    strict_1.default.deepEqual((0, appPickerList_1.filterApps)(pickerApps, 'ARC', 'all', added, running).map((a) => a.id), ['a']);
    strict_1.default.deepEqual((0, appPickerList_1.filterApps)(pickerApps, '', 'running', added, running).map((a) => a.id), ['z', 'c']);
    strict_1.default.deepEqual((0, appPickerList_1.filterApps)(pickerApps, '', 'added', added, running).map((a) => a.id), ['c']);
    strict_1.default.deepEqual((0, appPickerList_1.filterApps)(pickerApps, '', 'new', added, running).map((a) => a.id), ['z', 'a', '1']);
});
(0, node_test_1.default)('formatFingerprint shortens a fingerprint for display', () => {
    strict_1.default.equal((0, fingerprint_1.formatFingerprint)('a4:9f:12:7c:88:1d:00:ff'), 'A4 9F 12 7C · 88 1D');
    strict_1.default.equal((0, fingerprint_1.formatFingerprint)('a49f'), 'A4 9F');
    strict_1.default.equal((0, fingerprint_1.formatFingerprint)(undefined), 'Not available');
});
(0, node_test_1.default)('formatRelativeTime describes elapsed time', () => {
    const now = 1_000_000_000;
    strict_1.default.equal((0, relativeTime_1.formatRelativeTime)(now - 10_000, now), 'just now');
    strict_1.default.equal((0, relativeTime_1.formatRelativeTime)(now - 2 * 60_000, now), '2 minutes ago');
    strict_1.default.equal((0, relativeTime_1.formatRelativeTime)(now - 60 * 60_000, now), '1 hour ago');
    strict_1.default.equal((0, relativeTime_1.formatRelativeTime)(now - 3 * 86_400_000, now), '3 days ago');
    strict_1.default.equal((0, relativeTime_1.formatRelativeTime)(null, now), 'a while ago');
});
(0, node_test_1.default)('describePcTrust gives a plain label without exposing pin or address', () => {
    strict_1.default.deepEqual((0, pcTrust_1.describePcTrust)({ useTls: true, spkiPin: 'abc' }), {
        label: 'Secure',
        tone: 'success'
    });
    strict_1.default.deepEqual((0, pcTrust_1.describePcTrust)({ useTls: true, spkiPin: '' }), {
        label: 'Re-pair needed',
        tone: 'danger'
    });
    strict_1.default.deepEqual((0, pcTrust_1.describePcTrust)({ useTls: false, spkiPin: 'abc' }), {
        label: 'Not encrypted (dev)',
        tone: 'warning'
    });
});
const codeModeQr = () => sampleQr({
    pcId: '',
    pcName: 'your PC',
    spkiPin: '',
    certFingerprint: '',
    sessionId: '',
    challenge: ''
});
(0, node_test_1.default)('pairing with a code probes the PC pin, pins to it and sends a proof bound to it', async () => {
    const credStore = (0, secureCredentialStore_1.createSecureCredentialStore)(makeMemorySecureStore());
    const pcStore = (0, savedPcsStore_1.createSavedPcsStore)(makeMemoryAsyncStorage(), credStore);
    const socket = new MockSecureSocket();
    const steps = [];
    const probed = [];
    const handle = (0, pairingService_1.startPairingWithPc)({
        qr: codeModeQr(),
        code: 'K7M39QXP',
        deviceName: 'Pixel',
        devicePlatform: 'android',
        onStep: (s) => steps.push(s)
    }, {
        probePin: async (host, port) => {
            probed.push(`${host}:${port}`);
            return { ok: true, spkiPin: SAMPLE_SPKI_PIN };
        },
        createSocket: (opts) => {
            strict_1.default.equal(opts.expectedPin, SAMPLE_SPKI_PIN);
            return socket;
        },
        credStore,
        pcStore
    });
    await new Promise((r) => setTimeout(r, 5));
    strict_1.default.deepEqual(probed, ['192.168.1.42:5050']);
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
    strict_1.default.equal(JSON.parse(socket.sent[0]).type, 'pairing.code_start');
    socket.emitMessage({
        type: 'pairing.code_params',
        payload: { sessionId: 'sess-code', salt: '00112233445566778899aabbccddeeff', iterations: 20 }
    });
    await new Promise((r) => setTimeout(r, 20));
    const request = JSON.parse(socket.sent[1]);
    strict_1.default.equal(request.type, 'pairing.code_request');
    strict_1.default.equal(request.payload.sessionId, 'sess-code');
    const key = node_crypto_1.default.pbkdf2Sync('K7M39QXP', Buffer.from('00112233445566778899aabbccddeeff', 'hex'), 20, 32, 'sha256');
    const expected = node_crypto_1.default
        .createHmac('sha256', key)
        .update(['tapbridge-code-v1', SAMPLE_SPKI_PIN, 'sess-code', request.payload.deviceFingerprint].join('|'))
        .digest('hex');
    strict_1.default.equal(request.payload.proof, expected);
    strict_1.default.equal(JSON.stringify(request).includes('K7M39QXP'), false, 'the code is never sent');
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
    strict_1.default.equal(result.ok, true);
    const saved = await pcStore.loadSavedPcs();
    strict_1.default.equal(saved[0]?.pcId, 'pc-learned');
});
(0, node_test_1.default)('pairing with a code fails closed when the pin cannot be read or the PC answers with another pin', async () => {
    {
        const handle = (0, pairingService_1.startPairingWithPc)({ qr: codeModeQr(), code: 'K7M39QXP', deviceName: 'P', devicePlatform: 'android' }, {
            probePin: async () => ({ ok: false, message: 'no native module' }),
            createSocket: () => {
                throw new Error('must not connect without a pin');
            }
        });
        const result = await handle.promise;
        strict_1.default.equal(result.ok, false);
    }
    {
        const socket = new MockSecureSocket();
        const handle = (0, pairingService_1.startPairingWithPc)({ qr: codeModeQr(), code: 'K7M39QXP', deviceName: 'P', devicePlatform: 'android' }, {
            probePin: async () => ({ ok: true, spkiPin: SAMPLE_SPKI_PIN }),
            createSocket: () => socket
        });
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
        strict_1.default.equal(result.ok, false);
        strict_1.default.equal(socket.sent.length, 0);
    }
});
const pairingSteps_1 = require("../src/services/pairingSteps");
(0, node_test_1.default)('the pairing stage is working until approved, and rejected on any failed end', () => {
    strict_1.default.equal((0, pairingSteps_1.pairingStageState)('waiting_approval'), 'working');
    strict_1.default.equal((0, pairingSteps_1.pairingStageState)('connecting_tls'), 'working');
    strict_1.default.equal((0, pairingSteps_1.pairingStageState)('completed'), 'approved');
    for (const step of ['rejected', 'expired', 'cancelled', 'failed']) {
        strict_1.default.equal((0, pairingSteps_1.pairingStageState)(step), 'rejected');
    }
});
