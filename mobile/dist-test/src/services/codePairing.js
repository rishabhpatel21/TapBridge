"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.computeCodeProof = exports.parsePcAddress = exports.formatCodeInput = exports.normalizePairingCode = exports.CODE_LENGTH = exports.CODE_ALPHABET = void 0;
const cryptoHmac_1 = require("./cryptoHmac");
/** Must match pc-client/src/codePairing.ts. */
exports.CODE_ALPHABET = 'ACDEFGHJKMNPQRTUVWXY34679';
exports.CODE_LENGTH = 8;
const PROOF_CONTEXT = 'tapbridge-code-v1';
const MAX_ITERATIONS = 100_000;
const DEFAULT_PORT = 5050;
/** "k7m3-9qxp" and "K7M3 9QXP" both become "K7M39QXP". Null when it cannot be a code. */
const normalizePairingCode = (input) => {
    const cleaned = input.replace(/[\s-]/g, '').toUpperCase();
    if (cleaned.length !== exports.CODE_LENGTH)
        return null;
    for (const char of cleaned) {
        if (!exports.CODE_ALPHABET.includes(char))
            return null;
    }
    return cleaned;
};
exports.normalizePairingCode = normalizePairingCode;
/** Live formatting while typing: uppercase, drop separators and unknown characters, "XXXX-XXXX". */
const formatCodeInput = (input) => {
    const kept = input
        .toUpperCase()
        .split('')
        .filter((char) => exports.CODE_ALPHABET.includes(char))
        .slice(0, exports.CODE_LENGTH)
        .join('');
    return kept.length > 4 ? `${kept.slice(0, 4)}-${kept.slice(4)}` : kept;
};
exports.formatCodeInput = formatCodeInput;
/** Accepts "192.168.1.20" or "192.168.1.20:5050". IPv6 and host names are not accepted. */
const parsePcAddress = (input) => {
    const match = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(input.trim());
    if (!match)
        return null;
    const octets = match[1].split('.').map(Number);
    if (octets.some((octet) => octet > 255))
        return null;
    const port = match[2] ? Number(match[2]) : DEFAULT_PORT;
    if (port < 1 || port > 65535)
        return null;
    return { host: match[1], port };
};
exports.parsePcAddress = parsePcAddress;
/** The proof the PC checks. Returns null for parameters that look hostile or malformed. */
const computeCodeProof = (input) => {
    const salt = (0, cryptoHmac_1.hexToBytes)(input.saltHex);
    if (!salt || salt.length === 0 || salt.length > 64)
        return null;
    if (!Number.isInteger(input.iterations) || input.iterations < 1)
        return null;
    if (input.iterations > MAX_ITERATIONS)
        return null;
    const key = (0, cryptoHmac_1.pbkdf2Sha256Block)((0, cryptoHmac_1.utf8Bytes)(input.code), salt, input.iterations);
    const message = [PROOF_CONTEXT, input.spkiPin, input.sessionId, input.deviceFingerprint].join('|');
    return (0, cryptoHmac_1.bytesToHex)((0, cryptoHmac_1.hmacSha256Bytes)(key, (0, cryptoHmac_1.utf8Bytes)(message)));
};
exports.computeCodeProof = computeCodeProof;
