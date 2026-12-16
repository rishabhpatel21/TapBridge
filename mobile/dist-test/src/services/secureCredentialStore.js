"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.secureCredentialStore = exports.createSecureCredentialStore = void 0;
const getSecureStore = () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-secure-store');
};
const defaultBackend = {
    getItemAsync: (key) => getSecureStore().getItemAsync(key),
    setItemAsync: (key, value) => getSecureStore().setItemAsync(key, value),
    deleteItemAsync: (key) => getSecureStore().deleteItemAsync(key)
};
// Expo SecureStore keys only allow [a-zA-Z0-9._-]
const safeKey = (prefix, pcId) => `${prefix}_${pcId.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
const createSecureCredentialStore = (backend = defaultBackend) => ({
    async savePcCredential(pcId, secrets) {
        if (!secrets.credential ||
            !secrets.certFingerprint ||
            !secrets.deviceId ||
            secrets.pinFormat !== 'spki-sha256' ||
            !secrets.spkiPin) {
            throw new Error('Incomplete credential payload');
        }
        await backend.setItemAsync(safeKey('tapbridge_cred', pcId), JSON.stringify(secrets));
    },
    async getPcCredential(pcId) {
        try {
            const raw = await backend.getItemAsync(safeKey('tapbridge_cred', pcId));
            if (!raw)
                return { ok: false, reason: 'missing' };
            const parsed = JSON.parse(raw);
            if (!parsed.credential || !parsed.certFingerprint || !parsed.deviceId) {
                return { ok: false, reason: 'corrupted' };
            }
            if (parsed.pinFormat !== 'spki-sha256' || !parsed.spkiPin) {
                return { ok: false, reason: 'legacy_unpinned' };
            }
            return {
                ok: true,
                secrets: {
                    credential: parsed.credential,
                    pinFormat: 'spki-sha256',
                    spkiPin: parsed.spkiPin,
                    certFingerprint: parsed.certFingerprint,
                    deviceId: parsed.deviceId
                }
            };
        }
        catch {
            return { ok: false, reason: 'unavailable' };
        }
    },
    async deletePcCredential(pcId) {
        try {
            await backend.deleteItemAsync(safeKey('tapbridge_cred', pcId));
        }
        catch {
            // ignore missing/unavailable on cleanup
        }
    },
    async getOrCreateDeviceFingerprint() {
        const key = 'tapbridge_mobile_fp_v1';
        try {
            const existing = await backend.getItemAsync(key);
            if (existing && existing.length >= 16)
                return existing;
        }
        catch {
            // fall through
        }
        let hex = '';
        try {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const expoCrypto = require('expo-crypto');
            if (typeof expoCrypto.getRandomBytes === 'function') {
                const buf = expoCrypto.getRandomBytes(16);
                hex = Array.from(buf)
                    .map((b) => b.toString(16).padStart(2, '0'))
                    .join('');
            }
        }
        catch {
            // fall through
        }
        if (!hex) {
            hex = new Array(16)
                .fill(0)
                .map(() => Math.floor(Math.random() * 256)
                .toString(16)
                .padStart(2, '0'))
                .join('');
        }
        const fp = `mob_${hex}`;
        try {
            await backend.setItemAsync(key, fp);
        }
        catch {
            // ephemeral fallback if SecureStore unavailable
        }
        return fp;
    }
});
exports.createSecureCredentialStore = createSecureCredentialStore;
exports.secureCredentialStore = (0, exports.createSecureCredentialStore)();
