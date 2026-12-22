import crypto from 'crypto';

/** Characters people can read aloud and type: no 0/O, 1/I/L, 2/Z, 5/S, 8/B look-alikes. */
export const CODE_ALPHABET = 'ACDEFGHJKMNPQRTUVWXY34679';
export const CODE_LENGTH = 8;
export const CODE_GROUP_SIZE = 4;
export const CODE_KDF_ITERATIONS = 10_000;
export const CODE_SALT_BYTES = 16;
const PROOF_CONTEXT = 'tapbridge-code-v1';

/** A new random code. Uses rejection sampling so every character is equally likely. */
export const generatePairingCode = (): string => {
  const limit = 256 - (256 % CODE_ALPHABET.length);
  let code = '';
  while (code.length < CODE_LENGTH) {
    for (const byte of crypto.randomBytes(CODE_LENGTH * 2)) {
      if (byte >= limit) continue;
      code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
      if (code.length === CODE_LENGTH) break;
    }
  }
  return code;
};

/** "k7m2-9qxp" and "K7M2 9QXP" both become "K7M29QXP". Returns null if it cannot be a code. */
export const normalizePairingCode = (input: string): string | null => {
  const cleaned = input.replace(/[\s-]/g, '').toUpperCase();
  if (cleaned.length !== CODE_LENGTH) return null;
  for (const char of cleaned) {
    if (!CODE_ALPHABET.includes(char)) return null;
  }
  return cleaned;
};

/** "K7M29QXP" -> "K7M2-9QXP" for display. */
export const formatPairingCode = (code: string): string =>
  `${code.slice(0, CODE_GROUP_SIZE)}-${code.slice(CODE_GROUP_SIZE)}`;

export const generateCodeSalt = (): string => crypto.randomBytes(CODE_SALT_BYTES).toString('hex');

export type CodeProofInput = {
  code: string;
  saltHex: string;
  iterations: number;
  /** SPKI pin of the certificate the phone saw. A relay with another certificate cannot match. */
  spkiPin: string;
  sessionId: string;
  deviceFingerprint: string;
};

/**
 * Proof that the sender knows the code, bound to the certificate, this session and this device.
 * The slow key derivation makes guessing a captured proof offline impractical in the time the
 * code is valid.
 */
export const computeCodeProof = (input: CodeProofInput): string => {
  const key = crypto.pbkdf2Sync(
    input.code,
    Buffer.from(input.saltHex, 'hex'),
    input.iterations,
    32,
    'sha256'
  );
  const message = [PROOF_CONTEXT, input.spkiPin, input.sessionId, input.deviceFingerprint].join(
    '|'
  );
  return crypto.createHmac('sha256', key).update(message).digest('hex');
};

export const proofsMatch = (expectedHex: string, actualHex: string): boolean => {
  const expected = Buffer.from(expectedHex, 'utf8');
  const actual = Buffer.from(actualHex, 'utf8');
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};
