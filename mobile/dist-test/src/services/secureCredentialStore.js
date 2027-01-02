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
// Cryptographically secure bytes only: expo-crypto, else the platform CSPRNG.
// Never Math.random, because this ID identifies the phone to the PC.
const secureRandomBytes = (size) => {
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const expoCrypto = require('expo-crypto');
        if (typeof expoCrypto.getRandomBytes === 'function')
            return expoCrypto.getRandomBytes(size);
    }
    catch {
        // fall through to the platform CSPRNG
    }
    const platform = globalThis.crypto;
    if (typeof platform?.getRandomValues === 'function') {
        return platform.getRandomValues(new Uint8Array(size));
    }
    throw new Error('Secure random source is unavailable');
};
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
    /**
     * Stable per-install ID the PC uses to recognise this phone when it pairs
     * again. Throws when it cannot be read or saved: a throwaway ID would make
     * the PC list this phone as a new device on every pairing.
     */
    async getOrCreateDeviceFingerprint() {
        const key = 'tapbridge_mobile_fp_v1';
        const existing = await backend.getItemAsync(key);
        if (existing && existing.length >= 16)
            return existing;
        const hex = Array.from(secureRandomBytes(16))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
        const fp = `mob_${hex}`;
        await backend.setItemAsync(key, fp);
        return fp;
    }
});
exports.createSecureCredentialStore = createSecureCredentialStore;
exports.secureCredentialStore = (0, exports.createSecureCredentialStore)();
