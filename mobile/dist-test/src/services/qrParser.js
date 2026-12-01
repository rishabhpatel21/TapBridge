"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parsePairingQr = exports.SUPPORTED_PAIRING_VERSION = void 0;
exports.SUPPORTED_PAIRING_VERSION = 2;
const parsePairingQr = (raw, nowMs = Date.now()) => {
    if (typeof raw !== 'string' || !raw.trim()) {
        return { ok: false, code: 'invalid', message: 'Invalid QR code.' };
    }
    const trimmed = raw.trim();
    if (trimmed.startsWith('{')) {
        try {
            const legacy = JSON.parse(trimmed);
            if (legacy && typeof legacy === 'object' && ('token' in legacy || 'ip' in legacy || 'host' in legacy)) {
                return {
                    ok: false,
                    code: 'legacy_token',
                    message: 'Legacy shared-token QR codes are no longer supported. Update TapBridge Desktop and generate a new pairing QR.'
                };
            }
        }
        catch {
            // fall through
        }
    }
    if (!trimmed.startsWith('tapbridge://pair')) {
        return { ok: false, code: 'invalid', message: 'Not a TapBridge pairing QR code.' };
    }
    let url;
    try {
        url = new URL(trimmed);
    }
    catch {
        return { ok: false, code: 'invalid', message: 'Malformed pairing QR code.' };
    }
    const params = url.searchParams;
    if (params.get('token') && !params.get('sid')) {
        return {
            ok: false,
            code: 'legacy_token',
            message: 'Legacy shared-token QR codes are no longer supported. Update TapBridge Desktop and generate a new pairing QR.'
        };
    }
    const version = Number(params.get('v') ?? 0);
    if (version !== exports.SUPPORTED_PAIRING_VERSION) {
        return {
            ok: false,
            code: 'unsupported_version',
            message: `Unsupported pairing protocol version (${version || 'unknown'}).`
        };
    }
    const ip = params.get('ip')?.trim() ?? '';
    const port = Number(params.get('port') ?? 0);
    const tlsParam = params.get('tls');
    const useTls = tlsParam === '1' || tlsParam === 'true';
    const pcId = params.get('pcId')?.trim() ?? '';
    const pcName = params.get('pcName')?.trim() || 'TapBridge PC';
    const certFingerprint = (params.get('fp')?.trim() ?? '').toUpperCase();
    const sessionId = params.get('sid')?.trim() ?? '';
    const challenge = params.get('chal')?.trim() ?? '';
    const expiresAt = Number(params.get('exp') ?? 0);
    if (!ip ||
        !Number.isInteger(port) ||
        port < 1 ||
        port > 65535 ||
        !pcId ||
        !certFingerprint ||
        !sessionId ||
        !challenge ||
        !Number.isFinite(expiresAt) ||
        expiresAt <= 0) {
        return { ok: false, code: 'invalid', message: 'Incomplete pairing QR payload.' };
    }
    if (nowMs >= expiresAt) {
        return {
            ok: false,
            code: 'expired',
            message: 'This pairing QR code has expired. Regenerate the QR on your PC and scan again.'
        };
    }
    return {
        ok: true,
        payload: {
            protocolVersion: version,
            ip,
            port,
            useTls,
            pcId,
            pcName,
            certFingerprint,
            sessionId,
            challenge,
            expiresAt
        }
    };
};
exports.parsePairingQr = parsePairingQr;
