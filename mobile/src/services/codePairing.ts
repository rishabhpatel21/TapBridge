import {
  bytesToHex,
  hexToBytes,
  hmacSha256Bytes,
  pbkdf2Sha256Block,
  utf8Bytes
} from './cryptoHmac';

/** Must match pc-client/src/codePairing.ts. */
export const CODE_ALPHABET = 'ACDEFGHJKMNPQRTUVWXY34679';
export const CODE_LENGTH = 8;
const PROOF_CONTEXT = 'tapbridge-code-v1';
const MAX_ITERATIONS = 100_000;
const DEFAULT_PORT = 5050;

/** "k7m3-9qxp" and "K7M3 9QXP" both become "K7M39QXP". Null when it cannot be a code. */
export const normalizePairingCode = (input: string): string | null => {
  const cleaned = input.replace(/[\s-]/g, '').toUpperCase();
  if (cleaned.length !== CODE_LENGTH) return null;
  for (const char of cleaned) {
    if (!CODE_ALPHABET.includes(char)) return null;
  }
  return cleaned;
};

/** Live formatting while typing: uppercase, drop separators and unknown characters, "XXXX-XXXX". */
export const formatCodeInput = (input: string): string => {
  const kept = input
    .toUpperCase()
    .split('')
    .filter((char) => CODE_ALPHABET.includes(char))
    .slice(0, CODE_LENGTH)
    .join('');
  return kept.length > 4 ? `${kept.slice(0, 4)}-${kept.slice(4)}` : kept;
};

export type PcAddress = { host: string; port: number };

/** Accepts "192.168.1.20" or "192.168.1.20:5050". IPv6 and host names are not accepted. */
export const parsePcAddress = (input: string): PcAddress | null => {
  const match = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(input.trim());
  if (!match) return null;
  const octets = match[1].split('.').map(Number);
  if (octets.some((octet) => octet > 255)) return null;
  const port = match[2] ? Number(match[2]) : DEFAULT_PORT;
  if (port < 1 || port > 65535) return null;
  return { host: match[1], port };
};

/**
 * "192.168.1.34" becomes "192.168.1.". Null for anything outside the private ranges, because a
 * PC on the same network cannot share the start of a public address.
 */
export const privateSubnetPrefix = (ip: string): string | null => {
  const address = parsePcAddress(ip);
  if (!address) return null;
  const [first, second, third] = address.host.split('.').map(Number);
  const isPrivate =
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168);
  return isPrivate ? `${first}.${second}.${third}.` : null;
};

/** Joins the phone's own prefix with the last number shown on the PC. */
export const pcAddressFromLastNumber = (prefix: string, lastNumber: string): PcAddress | null => {
  const trimmed = lastNumber.trim();
  return /^\d{1,3}$/.test(trimmed) ? parsePcAddress(`${prefix}${trimmed}`) : null;
};

export type CodeProofInput = {
  code: string;
  saltHex: string;
  iterations: number;
  spkiPin: string;
  sessionId: string;
  deviceFingerprint: string;
};

/** The proof the PC checks. Returns null for parameters that look hostile or malformed. */
export const computeCodeProof = (input: CodeProofInput): string | null => {
  const salt = hexToBytes(input.saltHex);
  if (!salt || salt.length === 0 || salt.length > 64) return null;
  if (!Number.isInteger(input.iterations) || input.iterations < 1) return null;
  if (input.iterations > MAX_ITERATIONS) return null;
  const key = pbkdf2Sha256Block(utf8Bytes(input.code), salt, input.iterations);
  const message = [PROOF_CONTEXT, input.spkiPin, input.sessionId, input.deviceFingerprint].join(
    '|'
  );
  return bytesToHex(hmacSha256Bytes(key, utf8Bytes(message)));
};
