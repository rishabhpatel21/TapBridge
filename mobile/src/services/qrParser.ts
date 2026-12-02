import { PairingQrPayload } from '../types/pairing';

export const SUPPORTED_PAIRING_VERSION = 3;
export const SUPPORTED_PIN_FORMAT = 'spki-sha256' as const;

const CANONICAL_SPKI_PIN_RE = /^[A-Za-z0-9+/]{43}=$/;

export type QrParseResult =
  | { ok: true; payload: PairingQrPayload }
  | {
      ok: false;
      code:
        | 'invalid'
        | 'unsupported_version'
        | 'unsupported_pin_format'
        | 'expired'
        | 'legacy_token';
      message: string;
    };

export const isInsecureDevWsAllowed = (explicitOverride?: boolean): boolean => {
  if (typeof explicitOverride === 'boolean') return explicitOverride;
  const g = globalThis as { __DEV__?: boolean };
  return g.__DEV__ === true;
};

export const isValidSpkiPin = (pin: string): boolean => CANONICAL_SPKI_PIN_RE.test(pin.trim());

const isSafeEndpointHost = (host: string): boolean => {
  if (!host || host.length > 253) return false;
  if (/[\u0000-\u001f\u007f\s/@\\?#]/.test(host)) return false;
  return true;
};

export const parsePairingQr = (
  raw: string,
  nowMs = Date.now(),
  options?: { allowInsecureDevWs?: boolean }
): QrParseResult => {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, code: 'invalid', message: 'Invalid QR code.' };
  }

  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const legacy = JSON.parse(trimmed) as Record<string, unknown>;
      if (
        legacy &&
        typeof legacy === 'object' &&
        ('token' in legacy || 'ip' in legacy || 'host' in legacy)
      ) {
        return {
          ok: false,
          code: 'legacy_token',
          message:
            'Legacy shared-token QR codes are no longer supported. Update TapBridge Desktop and generate a new v3 pairing QR.'
        };
      }
    } catch {
      // fall through
    }
  }

  if (!trimmed.startsWith('tapbridge://pair')) {
    return { ok: false, code: 'invalid', message: 'Not a TapBridge pairing QR code.' };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, code: 'invalid', message: 'Malformed pairing QR code.' };
  }

  const params = url.searchParams;
  if (params.get('token') && !params.get('sid')) {
    return {
      ok: false,
      code: 'legacy_token',
      message:
        'Legacy shared-token QR codes are no longer supported. Update TapBridge Desktop and generate a new pairing QR.'
    };
  }

  const version = Number(params.get('v') ?? 0);
  if (version !== SUPPORTED_PAIRING_VERSION) {
    return {
      ok: false,
      code: 'unsupported_version',
      message: `Unsupported pairing protocol version (${version || 'unknown'}). Protocol v${SUPPORTED_PAIRING_VERSION} with SPKI pinning is required.`
    };
  }

  const pinAlg = params.get('pinAlg')?.trim() ?? '';
  if (pinAlg !== SUPPORTED_PIN_FORMAT) {
    return {
      ok: false,
      code: 'unsupported_pin_format',
      message: `Unsupported certificate pin format (${pinAlg || 'missing'}). Expected ${SUPPORTED_PIN_FORMAT}.`
    };
  }

  const spkiPin = params.get('pin')?.trim() ?? '';
  if (!isValidSpkiPin(spkiPin)) {
    return {
      ok: false,
      code: 'invalid',
      message: 'Invalid SPKI SHA-256 certificate pin in pairing QR.'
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

  if (
    !isSafeEndpointHost(ip) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !pcId ||
    !certFingerprint ||
    !sessionId ||
    !challenge ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= 0
  ) {
    return { ok: false, code: 'invalid', message: 'Incomplete or invalid pairing QR payload.' };
  }

  if (!useTls && !isInsecureDevWsAllowed(options?.allowInsecureDevWs)) {
    return {
      ok: false,
      code: 'invalid',
      message:
        'Unencrypted ws:// pairing is disabled in production builds. Enable TLS (wss://) on TapBridge Desktop.'
    };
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
      pinFormat: SUPPORTED_PIN_FORMAT,
      spkiPin,
      certFingerprint,
      sessionId,
      challenge,
      expiresAt
    }
  };
};
