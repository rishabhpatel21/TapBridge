import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { SecureSecretStore } from './secureStore';

export type DevicePlatform = 'android' | 'ios' | 'unknown';

export type PairedDeviceRecord = {
  deviceId: string;
  name: string;
  platform: DevicePlatform;
  deviceFingerprint: string;
  pairedAt: number;
  lastConnectedAt: number | null;
  revoked: boolean;
  revokedAt: number | null;
  credentialVersion: number;
  lastIp?: string;
};

type RegistryFile = {
  version: 1;
  devices: PairedDeviceRecord[];
};

const SECRET_PREFIX = 'device:';

const sanitizeName = (raw: string): string => {
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (cleaned || 'Mobile Device').slice(0, 80);
};

export class DeviceRegistry {
  private readonly filePath: string;
  private readonly secretStore: SecureSecretStore;
  private readonly ephemeral: boolean;
  private devices: PairedDeviceRecord[] = [];

  constructor(options: { dataDir: string; secretStore: SecureSecretStore; ephemeral?: boolean }) {
    this.filePath = path.join(options.dataDir, 'devices.json');
    this.secretStore = options.secretStore;
    this.ephemeral = Boolean(options.ephemeral);
    this.load();
  }

  private load(): void {
    if (this.ephemeral || !fs.existsSync(this.filePath)) {
      this.devices = [];
      return;
    }
    const stat = fs.lstatSync(this.filePath);
    if (stat.isSymbolicLink()) {
      throw new Error(`Security error: refusing symbolic link at ${this.filePath}`);
    }
    const raw = fs.readFileSync(this.filePath, 'utf8');
    if (!raw.trim()) {
      this.devices = [];
      return;
    }
    const parsed = JSON.parse(raw) as Partial<RegistryFile>;
    if (parsed.version !== 1 || !Array.isArray(parsed.devices)) {
      throw new Error('Corrupted device registry file');
    }
    this.devices = parsed.devices.map((d) => ({ ...d }));
  }

  private save(): void {
    if (this.ephemeral) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    if (fs.existsSync(this.filePath) && fs.lstatSync(this.filePath).isSymbolicLink()) {
      throw new Error(`Security error: refusing symbolic link at ${this.filePath}`);
    }
    const tmp = `${this.filePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
    const payload: RegistryFile = { version: 1, devices: this.devices };
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(tmp, 0o600);
    } catch {
      // ignore on Windows
    }
    fs.renameSync(tmp, this.filePath);
  }

  listDevices(): PairedDeviceRecord[] {
    return this.devices.map((d) => ({ ...d }));
  }

  getDevice(deviceId: string): PairedDeviceRecord | undefined {
    const found = this.devices.find((d) => d.deviceId === deviceId);
    return found ? { ...found } : undefined;
  }

  findByFingerprint(deviceFingerprint: string): PairedDeviceRecord | undefined {
    const fp = deviceFingerprint.trim();
    if (!fp || fp === 'unknown') return undefined;
    const found = this.devices.find((d) => d.deviceFingerprint === fp);
    return found ? { ...found } : undefined;
  }

  /**
   * Existing entries that look like the same phone under a new fingerprint:
   * same platform and same name (case-insensitive), different fingerprint.
   * Most recently used first, so the dialog's default is the phone's last entry.
   * The owner picks whether one of them is replaced.
   */
  findReplacementCandidates(input: {
    name: string;
    platform: DevicePlatform;
    deviceFingerprint: string;
  }): PairedDeviceRecord[] {
    const name = sanitizeName(input.name).toLowerCase();
    const fp = input.deviceFingerprint.trim();
    return this.devices
      .filter(
        (d) =>
          d.platform === input.platform &&
          d.name.toLowerCase() === name &&
          d.deviceFingerprint !== fp
      )
      .map((d) => ({ ...d }))
      .sort((a, b) => (b.lastConnectedAt ?? b.pairedAt) - (a.lastConnectedAt ?? a.pairedAt));
  }

  upsertDeviceForPairing(
    input: {
      name: string;
      platform: DevicePlatform;
      deviceFingerprint: string;
      ip?: string;
    },
    replaceDeviceId?: string
  ): {
    device: PairedDeviceRecord;
    credential: string;
    replacedPrevious: boolean;
    previousWasRevoked: boolean;
  } {
    const fp = input.deviceFingerprint.trim().slice(0, 128);
    if (fp && fp !== 'unknown') {
      const existingIdx = this.devices.findIndex((d) => d.deviceFingerprint === fp);
      if (existingIdx >= 0) {
        const existing = this.devices[existingIdx];
        const previousWasRevoked = existing.revoked;
        // Remove any duplicate older entries with the exact same fingerprint
        const duplicates = this.devices.filter(
          (d, i) => i !== existingIdx && d.deviceFingerprint === fp
        );
        for (const dup of duplicates) {
          this.secretStore.deleteSecret(`${SECRET_PREFIX}${dup.deviceId}`);
        }
        this.devices = this.devices.filter(
          (d, i) => i === existingIdx || d.deviceFingerprint !== fp
        );

        const credential = crypto.randomBytes(32).toString('base64url');
        existing.name = sanitizeName(input.name);
        existing.platform = input.platform;
        existing.pairedAt = Date.now();
        existing.revoked = false;
        existing.revokedAt = null;
        existing.credentialVersion += 1;
        if (input.ip) existing.lastIp = input.ip;

        this.secretStore.setSecret(`${SECRET_PREFIX}${existing.deviceId}`, credential);
        this.save();
        return {
          device: { ...existing },
          credential,
          replacedPrevious: true,
          previousWasRevoked
        };
      }
    }

    const replaceIdx = replaceDeviceId
      ? this.devices.findIndex((d) => d.deviceId === replaceDeviceId)
      : -1;
    if (replaceIdx >= 0 && fp && fp !== 'unknown') {
      const existing = this.devices[replaceIdx];
      const previousWasRevoked = existing.revoked;
      const credential = crypto.randomBytes(32).toString('base64url');
      existing.name = sanitizeName(input.name);
      existing.platform = input.platform;
      existing.deviceFingerprint = fp;
      existing.pairedAt = Date.now();
      existing.revoked = false;
      existing.revokedAt = null;
      existing.credentialVersion += 1;
      if (input.ip) existing.lastIp = input.ip;
      this.secretStore.setSecret(`${SECRET_PREFIX}${existing.deviceId}`, credential);
      this.save();
      return { device: { ...existing }, credential, replacedPrevious: true, previousWasRevoked };
    }

    const created = this.createDevice(input);
    return { ...created, replacedPrevious: false, previousWasRevoked: false };
  }

  createDevice(input: {
    name: string;
    platform: DevicePlatform;
    deviceFingerprint: string;
    ip?: string;
  }): { device: PairedDeviceRecord; credential: string } {
    const deviceId = `dev_${crypto.randomBytes(8).toString('hex')}`;
    const credential = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();

    const record: PairedDeviceRecord = {
      deviceId,
      name: sanitizeName(input.name),
      platform: input.platform,
      deviceFingerprint: input.deviceFingerprint.slice(0, 128),
      pairedAt: now,
      lastConnectedAt: null,
      revoked: false,
      revokedAt: null,
      credentialVersion: 1,
      lastIp: input.ip
    };

    this.secretStore.setSecret(`${SECRET_PREFIX}${deviceId}`, credential);
    this.devices.push(record);
    this.save();

    return { device: { ...record }, credential };
  }

  verifyProof(input: {
    deviceId: string;
    nonce: string;
    certFingerprint: string;
    proofHex: string;
  }):
    | { ok: true; device: PairedDeviceRecord }
    | { ok: false; reason: 'unknown' | 'revoked' | 'invalid' } {
    const record = this.devices.find((d) => d.deviceId === input.deviceId);
    if (!record) {
      return { ok: false, reason: 'unknown' };
    }
    if (record.revoked) {
      return { ok: false, reason: 'revoked' };
    }

    const secret = this.secretStore.getSecret(`${SECRET_PREFIX}${record.deviceId}`);
    if (!secret) {
      return { ok: false, reason: 'invalid' };
    }

    if (!/^[0-9a-f]{64}$/i.test(input.proofHex)) {
      return { ok: false, reason: 'invalid' };
    }

    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${input.nonce}|${record.deviceId}|${input.certFingerprint}`)
      .digest();
    const actual = Buffer.from(input.proofHex, 'hex');
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
      return { ok: false, reason: 'invalid' };
    }

    return { ok: true, device: { ...record } };
  }

  recordConnection(deviceId: string, ip?: string): PairedDeviceRecord | undefined {
    const record = this.devices.find((d) => d.deviceId === deviceId);
    if (!record || record.revoked) return undefined;
    record.lastConnectedAt = Date.now();
    if (ip) record.lastIp = ip;
    this.save();
    return { ...record };
  }

  renameDevice(deviceId: string, newName: string): PairedDeviceRecord | null {
    const record = this.devices.find((d) => d.deviceId === deviceId);
    if (!record) return null;
    record.name = sanitizeName(newName);
    this.save();
    return { ...record };
  }

  revokeDevice(deviceId: string): PairedDeviceRecord | null {
    const record = this.devices.find((d) => d.deviceId === deviceId);
    if (!record) return null;
    record.revoked = true;
    record.revokedAt = Date.now();
    this.secretStore.deleteSecret(`${SECRET_PREFIX}${deviceId}`);
    this.save();
    return { ...record };
  }

  rotateCredential(deviceId: string): { device: PairedDeviceRecord; credential: string } | null {
    const record = this.devices.find((d) => d.deviceId === deviceId);
    if (!record || record.revoked) return null;
    const credential = crypto.randomBytes(32).toString('base64url');
    this.secretStore.setSecret(`${SECRET_PREFIX}${deviceId}`, credential);
    record.credentialVersion += 1;
    this.save();
    return { device: { ...record }, credential };
  }

  deleteDevice(deviceId: string): PairedDeviceRecord | null {
    const idx = this.devices.findIndex((d) => d.deviceId === deviceId);
    if (idx < 0) return null;
    const [removed] = this.devices.splice(idx, 1);
    this.secretStore.deleteSecret(`${SECRET_PREFIX}${deviceId}`);
    this.save();
    return { ...removed };
  }
}
