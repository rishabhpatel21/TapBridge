"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.formatFingerprint = void 0;
const FINGERPRINT_GROUPS = 6;
const FIRST_LINE_GROUPS = 4;
// First bytes of a certificate fingerprint as "A4 9F 12 7C · 88 1D", for a
// quick visual check against the PC. The full value stays in Advanced.
const formatFingerprint = (fingerprint) => {
    const hex = (fingerprint ?? '').replace(/[^0-9a-fA-F]/g, '').toUpperCase();
    const pairs = hex.match(/.{2}/g)?.slice(0, FINGERPRINT_GROUPS) ?? [];
    if (pairs.length === 0)
        return 'Not available';
    const first = pairs.slice(0, FIRST_LINE_GROUPS).join(' ');
    const rest = pairs.slice(FIRST_LINE_GROUPS).join(' ');
    return rest ? `${first} · ${rest}` : first;
};
exports.formatFingerprint = formatFingerprint;
