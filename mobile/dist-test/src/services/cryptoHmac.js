"use strict";
// Pure TypeScript SHA-256 + RFC 2104 HMAC-SHA256 for consistent synchronous execution
// across Expo Go (Hermes), React Native, and Node.js unit tests without extra dependencies.
Object.defineProperty(exports, "__esModule", { value: true });
exports.utf8Bytes = exports.hexToBytes = exports.bytesToHex = exports.pbkdf2Sha256Block = exports.hmacSha256Bytes = exports.hmacSha256Hex = exports.sha256Bytes = void 0;
const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);
const rotr = (n, x) => (x >>> n) | (x << (32 - n));
const utf8ToBytes = (str) => {
    const bytes = [];
    for (let i = 0; i < str.length; i += 1) {
        let code = str.charCodeAt(i);
        if (code < 0x80) {
            bytes.push(code);
        }
        else if (code < 0x800) {
            bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        }
        else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
            const next = str.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
                code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
                i += 1;
                bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
            }
        }
        else {
            bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
    }
    return new Uint8Array(bytes);
};
const sha256Bytes = (data) => {
    const bitLen = data.length * 8;
    const padLen = ((data.length + 9 + 63) >> 6) << 6;
    const padded = new Uint8Array(padLen);
    padded.set(data);
    padded[data.length] = 0x80;
    const view = new DataView(padded.buffer);
    view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
    view.setUint32(padLen - 4, bitLen >>> 0, false);
    let h0 = 0x6a09e667;
    let h1 = 0xbb67ae85;
    let h2 = 0x3c6ef372;
    let h3 = 0xa54ff53a;
    let h4 = 0x510e527f;
    let h5 = 0x9b05688c;
    let h6 = 0x1f83d9ab;
    let h7 = 0x5be0cd19;
    const w = new Uint32Array(64);
    for (let offset = 0; offset < padLen; offset += 64) {
        for (let i = 0; i < 16; i += 1) {
            w[i] = view.getUint32(offset + i * 4, false);
        }
        for (let i = 16; i < 64; i += 1) {
            const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
            const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
        }
        let a = h0;
        let b = h1;
        let c = h2;
        let d = h3;
        let e = h4;
        let f = h5;
        let g = h6;
        let h = h7;
        for (let i = 0; i < 64; i += 1) {
            const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
            const ch = (e & f) ^ (~e & g);
            const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
            const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const temp2 = (S0 + maj) >>> 0;
            h = g;
            g = f;
            f = e;
            e = (d + temp1) >>> 0;
            d = c;
            c = b;
            b = a;
            a = (temp1 + temp2) >>> 0;
        }
        h0 = (h0 + a) >>> 0;
        h1 = (h1 + b) >>> 0;
        h2 = (h2 + c) >>> 0;
        h3 = (h3 + d) >>> 0;
        h4 = (h4 + e) >>> 0;
        h5 = (h5 + f) >>> 0;
        h6 = (h6 + g) >>> 0;
        h7 = (h7 + h) >>> 0;
    }
    const out = new Uint8Array(32);
    const outView = new DataView(out.buffer);
    outView.setUint32(0, h0, false);
    outView.setUint32(4, h1, false);
    outView.setUint32(8, h2, false);
    outView.setUint32(12, h3, false);
    outView.setUint32(16, h4, false);
    outView.setUint32(20, h5, false);
    outView.setUint32(24, h6, false);
    outView.setUint32(28, h7, false);
    return out;
};
exports.sha256Bytes = sha256Bytes;
const hmacSha256Hex = (keyStr, msgStr) => {
    let key = utf8ToBytes(keyStr);
    if (key.length > 64) {
        key = (0, exports.sha256Bytes)(key);
    }
    const blockKey = new Uint8Array(64);
    blockKey.set(key);
    const oPad = new Uint8Array(64);
    const iPad = new Uint8Array(64);
    for (let i = 0; i < 64; i += 1) {
        oPad[i] = blockKey[i] ^ 0x5c;
        iPad[i] = blockKey[i] ^ 0x36;
    }
    const msg = utf8ToBytes(msgStr);
    const innerInput = new Uint8Array(64 + msg.length);
    innerInput.set(iPad);
    innerInput.set(msg, 64);
    const innerHash = (0, exports.sha256Bytes)(innerInput);
    const outerInput = new Uint8Array(64 + 32);
    outerInput.set(oPad);
    outerInput.set(innerHash, 64);
    const finalHash = (0, exports.sha256Bytes)(outerInput);
    let hex = '';
    for (let i = 0; i < finalHash.length; i += 1) {
        hex += finalHash[i].toString(16).padStart(2, '0');
    }
    return hex;
};
exports.hmacSha256Hex = hmacSha256Hex;
const BLOCK_SIZE = 64;
/** HMAC-SHA256 over raw bytes, as used inside PBKDF2. */
const hmacSha256Bytes = (keyBytes, msg) => {
    const key = keyBytes.length > BLOCK_SIZE ? (0, exports.sha256Bytes)(keyBytes) : keyBytes;
    const iPad = new Uint8Array(BLOCK_SIZE + msg.length);
    const oPad = new Uint8Array(BLOCK_SIZE + 32);
    for (let i = 0; i < BLOCK_SIZE; i += 1) {
        const k = i < key.length ? key[i] : 0;
        iPad[i] = k ^ 0x36;
        oPad[i] = k ^ 0x5c;
    }
    iPad.set(msg, BLOCK_SIZE);
    oPad.set((0, exports.sha256Bytes)(iPad), BLOCK_SIZE);
    return (0, exports.sha256Bytes)(oPad);
};
exports.hmacSha256Bytes = hmacSha256Bytes;
/** PBKDF2-HMAC-SHA256 producing a single 32-byte block, matching Node's pbkdf2Sync(..., 32). */
const pbkdf2Sha256Block = (password, salt, iterations) => {
    const first = new Uint8Array(salt.length + 4);
    first.set(salt);
    first[salt.length + 3] = 1; // block index 1, big endian
    let u = (0, exports.hmacSha256Bytes)(password, first);
    const result = Uint8Array.from(u);
    for (let i = 1; i < iterations; i += 1) {
        u = (0, exports.hmacSha256Bytes)(password, u);
        for (let j = 0; j < 32; j += 1)
            result[j] ^= u[j];
    }
    return result;
};
exports.pbkdf2Sha256Block = pbkdf2Sha256Block;
const bytesToHex = (bytes) => {
    let hex = '';
    for (let i = 0; i < bytes.length; i += 1)
        hex += bytes[i].toString(16).padStart(2, '0');
    return hex;
};
exports.bytesToHex = bytesToHex;
const hexToBytes = (hex) => {
    if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex))
        return null;
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i += 1)
        out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return out;
};
exports.hexToBytes = hexToBytes;
const utf8Bytes = (value) => utf8ToBytes(value);
exports.utf8Bytes = utf8Bytes;
