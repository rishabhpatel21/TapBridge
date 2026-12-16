import fs from 'fs';
import path from 'path';
import os from 'os';
import net from 'net';
import crypto from 'crypto';
import { SecureSecretStore } from './secureStore';

// Minimal ASN.1 DER encoder for generating self-signed X.509 v3 ECDSA P-256 certificates
// using only Node.js built-in `crypto` (zero external OpenSSL CLI or npm dependencies).

const encodeLength = (len: number): Buffer => {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
};

const derTag = (tag: number, content: Buffer): Buffer =>
  Buffer.concat([Buffer.from([tag]), encodeLength(content.length), content]);

const derSeq = (...items: Buffer[]) => derTag(0x30, Buffer.concat(items));
const derSet = (...items: Buffer[]) => derTag(0x31, Buffer.concat(items));
const derInt = (buf: Buffer) => {
  let b = buf;
  while (b.length > 1 && b[0] === 0 && (b[1] & 0x80) === 0) {
    b = b.subarray(1);
  }
  if (b[0] & 0x80) {
    b = Buffer.concat([Buffer.from([0]), b]);
  }
  return derTag(0x02, b);
};
const derBitString = (buf: Buffer) => derTag(0x03, Buffer.concat([Buffer.from([0]), buf]));
const derOctetString = (buf: Buffer) => derTag(0x04, buf);
const derUtf8 = (str: string) => derTag(0x0c, Buffer.from(str, 'utf8'));
const derUtcTime = (date: Date) => {
  const pad = (v: number) => String(v).padStart(2, '0');
  const yy = String(date.getUTCFullYear() % 100).padStart(2, '0');
  const formatted = `${yy}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(
    date.getUTCHours()
  )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return derTag(0x17, Buffer.from(formatted, 'ascii'));
};

const derOid = (oid: string): Buffer => {
  const parts = oid.split('.').map(Number);
  const out: number[] = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i += 1) {
    let val = parts[i];
    const encoded: number[] = [];
    encoded.unshift(val & 0x7f);
    val >>= 7;
    while (val > 0) {
      encoded.unshift((val & 0x7f) | 0x80);
      val >>= 7;
    }
    out.push(...encoded);
  }
  return derTag(0x06, Buffer.from(out));
};

const OID_ECDSA_WITH_SHA256 = '1.2.840.10045.4.3.2';
const OID_COMMON_NAME = '2.5.4.3';
const OID_KEY_USAGE = '2.5.29.15';
const OID_EXT_KEY_USAGE = '2.5.29.37';
const OID_BASIC_CONSTRAINTS = '2.5.29.19';
const OID_SUBJECT_ALT_NAME = '2.5.29.17';
const OID_SERVER_AUTH = '1.3.6.1.5.5.7.3.1';

const buildName = (commonName: string) =>
  derSeq(derSet(derSeq(derOid(OID_COMMON_NAME), derUtf8(commonName))));

const parseIpv6Bytes = (rawIp: string): number[] | null => {
  const clean = rawIp.split('%')[0].toLowerCase();
  if (!net.isIPv6(clean)) return null;
  const parts = clean.split('::');
  if (parts.length > 2) return null;
  const left = parts[0] ? parts[0].split(':').filter(Boolean) : [];
  const right = parts[1] ? parts[1].split(':').filter(Boolean) : [];
  const expand = (groups: string[]) => {
    const out: number[] = [];
    for (const g of groups) {
      if (g.includes('.')) {
        const octs = g.split('.').map(Number);
        if (octs.length !== 4) return null;
        out.push((octs[0] << 8) | octs[1], (octs[2] << 8) | octs[3]);
      } else {
        out.push(parseInt(g, 16));
      }
    }
    return out;
  };
  const leftNums = expand(left);
  const rightNums = expand(right);
  if (!leftNums || !rightNums) return null;
  const missing = 8 - (leftNums.length + rightNums.length);
  if (missing < 0) return null;
  const full = [...leftNums, ...new Array<number>(missing).fill(0), ...rightNums];
  const bytes: number[] = [];
  for (const word of full) {
    bytes.push((word >> 8) & 0xff, word & 0xff);
  }
  return bytes;
};

const buildSanExtension = (dnsNames: string[], ipAddresses: string[]) => {
  const entries: Buffer[] = [];
  for (const dns of dnsNames) {
    entries.push(derTag(0x82, Buffer.from(dns, 'ascii')));
  }
  for (const ip of ipAddresses) {
    const clean = ip.split('%')[0];
    if (net.isIPv4(clean)) {
      entries.push(derTag(0x87, Buffer.from(clean.split('.').map(Number))));
    } else {
      const ipv6Bytes = parseIpv6Bytes(clean);
      if (ipv6Bytes) {
        entries.push(derTag(0x87, Buffer.from(ipv6Bytes)));
      }
    }
  }
  return derSeq(derOid(OID_SUBJECT_ALT_NAME), derOctetString(derSeq(...entries)));
};

const derToPem = (label: string, der: Buffer) => {
  const b64 = der.toString('base64');
  const lines = b64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
};

const pemToDer = (pem: string): Buffer => {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return Buffer.from(body, 'base64');
};

export const formatFingerprint = (der: Buffer): string => {
  const hex = crypto.createHash('sha256').update(der).digest('hex').toUpperCase();
  return hex.match(/.{2}/g)?.join(':') ?? hex;
};

export const computeSpkiPin = (spkiDer: Buffer): string =>
  crypto.createHash('sha256').update(spkiDer).digest('base64');

export type GeneratedTlsIdentity = {
  pcId: string;
  pcName: string;
  certPem: string;
  keyPem: string;
  certFingerprint: string;
  spkiPin: string;
  pinFormat: 'spki-sha256';
  expiresAt: number;
};

export const generateSelfSignedTlsIdentity = (
  options: {
    pcName?: string;
    ips?: string[];
    validityDays?: number;
    existingKeyPem?: string;
    notBefore?: Date;
    notAfter?: Date;
    includeLoopbackSans?: boolean;
  } = {}
): GeneratedTlsIdentity => {
  const pcName = options.pcName || os.hostname() || 'TapBridge-PC';
  const validityDays = options.validityDays ?? 365;
  const keyPair = options.existingKeyPem
    ? {
        privateKey: crypto.createPrivateKey(options.existingKeyPem),
        publicKey: crypto.createPublicKey(options.existingKeyPem)
      }
    : crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { publicKey, privateKey } = keyPair;

  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const keyPem =
    options.existingKeyPem ?? (privateKey.export({ type: 'pkcs8', format: 'pem' }) as string);

  const serial = crypto.randomBytes(16);
  serial[0] &= 0x7f;
  if (serial[0] === 0) serial[0] = 1;

  const now = new Date();
  const notBefore = options.notBefore ?? new Date(now.getTime() - 60_000);
  const notAfter = options.notAfter ?? new Date(now.getTime() + validityDays * 86_400_000);

  const algId = derSeq(derOid(OID_ECDSA_WITH_SHA256));
  const issuer = buildName(`TapBridge (${pcName})`);
  const validity = derSeq(derUtcTime(notBefore), derUtcTime(notAfter));

  const basicConstraints = derSeq(
    derOid(OID_BASIC_CONSTRAINTS),
    Buffer.from([0x01, 0x01, 0xff]), // critical = TRUE
    derOctetString(derSeq())
  );
  // KeyUsage (leaf CA:FALSE): digitalSignature (bit 0) + keyEncipherment (bit 2) = 0xA0 (5 unused bits)
  const keyUsage = derSeq(
    derOid(OID_KEY_USAGE),
    Buffer.from([0x01, 0x01, 0xff]),
    derOctetString(derTag(0x03, Buffer.from([0x05, 0xa0])))
  );
  const extKeyUsage = derSeq(
    derOid(OID_EXT_KEY_USAGE),
    derOctetString(derSeq(derOid(OID_SERVER_AUTH)))
  );

  const includeLoopbackSans = options.includeLoopbackSans ?? true;
  const uniqueIps = Array.from(
    new Set(
      includeLoopbackSans ? ['127.0.0.1', '::1', ...(options.ips ?? [])] : (options.ips ?? [])
    )
  );
  const dnsCandidates = Array.from(
    new Set(includeLoopbackSans ? ['localhost', pcName].filter(Boolean) : [pcName].filter(Boolean))
  );
  const sanExt = buildSanExtension(dnsCandidates, uniqueIps);
  const extensions = derTag(0xa3, derSeq(basicConstraints, keyUsage, extKeyUsage, sanExt));

  const tbsCertificate = derSeq(
    derTag(0xa0, derInt(Buffer.from([2]))), // version v3 (2)
    derInt(serial),
    algId,
    issuer,
    validity,
    issuer,
    spkiDer,
    extensions
  );

  const signer = crypto.createSign('SHA256');
  signer.update(tbsCertificate);
  const sigDer = signer.sign(privateKey);

  const certDer = derSeq(tbsCertificate, algId, derBitString(sigDer));
  const certPem = derToPem('CERTIFICATE', certDer);
  const certFingerprint = formatFingerprint(certDer);
  const spkiPin = computeSpkiPin(spkiDer);
  const pcId = `pc_${crypto.createHash('sha256').update(spkiDer).digest('hex').slice(0, 12)}`;

  return {
    pcId,
    pcName,
    certPem,
    keyPem,
    certFingerprint,
    spkiPin,
    pinFormat: 'spki-sha256',
    expiresAt: notAfter.getTime()
  };
};

const TLS_KEY_SECRET = 'tls:privateKeyPem';
const TLS_META_FILE = 'tls.identity.json';
const TLS_CERT_FILE = 'server.crt';

const certCoversRequiredSans = (
  certPem: string,
  requiredIps: string[],
  dnsName: string
): boolean => {
  try {
    const x509 = new crypto.X509Certificate(certPem);
    const sanStr = x509.subjectAltName ?? '';
    const sanIpv6Bytes = sanStr
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.startsWith('IP Address:'))
      .map((entry) => parseIpv6Bytes(entry.slice('IP Address:'.length).trim()))
      .filter((b): b is number[] => Boolean(b))
      .map((b) => Buffer.from(b).toString('hex'));

    for (const ip of requiredIps) {
      const clean = ip.split('%')[0];
      if (net.isIPv4(clean)) {
        if (!sanStr.includes(`IP Address:${clean}`)) return false;
      } else {
        const bytes = parseIpv6Bytes(clean);
        if (!bytes) return false;
        const hex = Buffer.from(bytes).toString('hex');
        if (!sanIpv6Bytes.includes(hex)) return false;
      }
    }
    if (dnsName && !sanStr.includes(`DNS:${dnsName}`)) {
      return false;
    }
    return sanStr.includes('DNS:localhost');
  } catch {
    return false;
  }
};

export const loadOrCreateTlsIdentity = (options: {
  dataDir: string;
  secretStore: SecureSecretStore;
  pcName?: string;
  ips?: string[];
  ephemeral?: boolean;
}): GeneratedTlsIdentity => {
  const certPath = path.join(options.dataDir, TLS_CERT_FILE);
  const metaPath = path.join(options.dataDir, TLS_META_FILE);
  const pcName = options.pcName || os.hostname() || 'TapBridge-PC';
  const requiredIps = Array.from(new Set(['127.0.0.1', ...(options.ips ?? [])]));

  const existingKey = options.secretStore.getSecret(TLS_KEY_SECRET);
  if (!options.ephemeral && existingKey && fs.existsSync(certPath) && fs.existsSync(metaPath)) {
    try {
      const certPem = fs.readFileSync(certPath, 'utf8');
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as {
        pcId: string;
        pcName: string;
        spkiPin?: string;
        expiresAt: number;
      };
      const x509 = new crypto.X509Certificate(certPem);
      const spkiDer = x509.publicKey.export({ type: 'spki', format: 'der' });
      const spkiPin = computeSpkiPin(spkiDer);
      const certDer = pemToDer(certPem);
      const certFingerprint = formatFingerprint(certDer);
      const validFromMs = Date.parse(x509.validFrom);
      const validToMs = Date.parse(x509.validTo);
      const nowMs = Date.now();
      const privateKeyMatches = x509.checkPrivateKey(crypto.createPrivateKey(existingKey));
      const hasInvalidCaUsage = Boolean(x509.keyUsage?.includes('Certificate Sign'));
      if (
        meta.pcId &&
        privateKeyMatches &&
        !hasInvalidCaUsage &&
        Number.isFinite(validFromMs) &&
        Number.isFinite(validToMs) &&
        validFromMs <= nowMs &&
        validToMs > nowMs + 7 * 86_400_000 &&
        meta.expiresAt > nowMs + 7 * 86_400_000 &&
        certCoversRequiredSans(certPem, requiredIps, pcName)
      ) {
        return {
          pcId: meta.pcId,
          pcName: options.pcName || meta.pcName,
          certPem,
          keyPem: existingKey,
          certFingerprint,
          spkiPin,
          pinFormat: 'spki-sha256',
          expiresAt: meta.expiresAt
        };
      }
    } catch {
      // Regenerate below if corrupted or SANs changed
    }
  }

  // Re-use persistent private key when refreshing SANs/renewing cert so SPKI pin stays stable.
  const generated = generateSelfSignedTlsIdentity({
    pcName,
    ips: options.ips,
    existingKeyPem: existingKey ?? undefined
  });
  if (!existingKey) {
    options.secretStore.setSecret(TLS_KEY_SECRET, generated.keyPem);
  }

  if (!options.ephemeral) {
    fs.mkdirSync(options.dataDir, { recursive: true });
    fs.writeFileSync(certPath, generated.certPem, 'utf8');
    fs.writeFileSync(
      metaPath,
      JSON.stringify(
        {
          pcId: generated.pcId,
          pcName: generated.pcName,
          certFingerprint: generated.certFingerprint,
          spkiPin: generated.spkiPin,
          pinFormat: generated.pinFormat,
          expiresAt: generated.expiresAt
        },
        null,
        2
      ),
      'utf8'
    );
  }

  return generated;
};
