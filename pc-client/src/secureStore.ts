import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { execFileSync } from 'child_process';

export type MasterKeyProvider = {
  name: string;
  loadOrCreateMasterKey: () => Buffer;
};

type VaultFile = {
  version: 1;
  entries: Record<string, { iv: string; tag: string; data: string }>;
};

const SERVICE_NAME = 'com.tapbridge.pc-client';
const ACCOUNT_NAME = 'master-key';

const assertNotSymlink = (targetPath: string) => {
  if (fs.existsSync(targetPath)) {
    const stat = fs.lstatSync(targetPath);
    if (stat.isSymbolicLink()) {
      throw new Error(`Security error: refusing symbolic link at ${targetPath}`);
    }
  }
};

const createDpapiProvider = (keyFilePath: string): MasterKeyProvider => ({
  name: 'windows-dpapi',
  loadOrCreateMasterKey: () => {
    const dir = path.dirname(keyFilePath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    assertNotSymlink(keyFilePath);

    if (fs.existsSync(keyFilePath)) {
      const psUnprotect = `
$b64 = [System.IO.File]::ReadAllText($env:TAPBRIDGE_KEY_FILE, [System.Text.Encoding]::UTF8).Trim()
$enc = [Convert]::FromBase64String($b64)
Add-Type -AssemblyName System.Security
$raw = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[Convert]::ToBase64String($raw)
`;
      const encoded = Buffer.from(psUnprotect, 'utf16le').toString('base64');
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        {
          env: { ...process.env, TAPBRIDGE_KEY_FILE: keyFilePath },
          windowsHide: true,
          timeout: 10_000
        }
      )
        .toString('utf8')
        .trim();
      const buf = Buffer.from(out, 'base64');
      if (buf.length !== 32) {
        throw new Error('Corrupted DPAPI master key');
      }
      return buf;
    }

    const masterKey = crypto.randomBytes(32);
    const psProtect = `
Add-Type -AssemblyName System.Security
$raw = [Convert]::FromBase64String($env:TAPBRIDGE_RAW_KEY)
$enc = [System.Security.Cryptography.ProtectedData]::Protect($raw, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
[System.IO.File]::WriteAllText($env:TAPBRIDGE_KEY_FILE, [Convert]::ToBase64String($enc), [System.Text.Encoding]::UTF8)
`;
    const encoded = Buffer.from(psProtect, 'utf16le').toString('base64');
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      {
        env: {
          ...process.env,
          TAPBRIDGE_KEY_FILE: keyFilePath,
          TAPBRIDGE_RAW_KEY: masterKey.toString('base64')
        },
        windowsHide: true,
        timeout: 10_000
      }
    );
    try {
      fs.chmodSync(keyFilePath, 0o600);
    } catch {
      // ignore chmod failures on Windows
    }
    return masterKey;
  }
});

const createKeychainProvider = (vaultExists: () => boolean): MasterKeyProvider => ({
  name: 'macos-keychain',
  loadOrCreateMasterKey: () => {
    let notFound = false;
    try {
      const existing = execFileSync(
        'security',
        ['find-generic-password', '-s', SERVICE_NAME, '-a', ACCOUNT_NAME, '-w'],
        { timeout: 5_000, stdio: ['ignore', 'pipe', 'pipe'] }
      )
        .toString('utf8')
        .trim();
      const buf = Buffer.from(existing, 'base64');
      if (buf.length !== 32) {
        throw new Error('Corrupted macOS Keychain master key');
      }
      return buf;
    } catch (err) {
      const e = err as { status?: number; code?: string; message?: string };
      // status 44 (errSecItemNotFound) is the only case where generating a new key is safe.
      if (e.code !== 'ENOENT' && e.status === 44) {
        notFound = true;
      } else {
        throw new Error(`macOS Keychain lookup failed (${e.message || 'access denied or locked'})`);
      }
    }
    if (!notFound || vaultExists()) {
      throw new Error('Refusing to overwrite existing encrypted vault with a new Keychain key');
    }
    const masterKey = crypto.randomBytes(32);
    execFileSync(
      'security',
      [
        'add-generic-password',
        '-s',
        SERVICE_NAME,
        '-a',
        ACCOUNT_NAME,
        '-w',
        masterKey.toString('base64')
      ],
      { timeout: 5_000, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    return masterKey;
  }
});

const createLibsecretProvider = (vaultExists: () => boolean): MasterKeyProvider => ({
  name: 'linux-libsecret',
  loadOrCreateMasterKey: () => {
    let notFound = false;
    try {
      const existing = execFileSync(
        'secret-tool',
        ['lookup', 'service', SERVICE_NAME, 'account', ACCOUNT_NAME],
        { timeout: 5_000, stdio: ['ignore', 'pipe', 'pipe'] }
      )
        .toString('utf8')
        .trim();
      if (!existing) {
        notFound = true;
      } else {
        const buf = Buffer.from(existing, 'base64');
        if (buf.length !== 32) {
          throw new Error('Corrupted Linux keyring master key');
        }
        return buf;
      }
    } catch (err) {
      const e = err as { status?: number; code?: string; stderr?: Buffer; message?: string };
      const stderrText = e.stderr ? e.stderr.toString('utf8').trim() : '';
      // secret-tool exits 1 with empty stderr when item is absent; non-empty stderr or ENOENT means locked/missing daemon/CLI.
      if (e.code === 'ENOENT') {
        throw new Error('Linux secret-tool CLI is unavailable; cannot unlock secret store');
      }
      if (e.status === 1 && !stderrText) {
        notFound = true;
      } else {
        throw new Error(
          `Linux keyring unavailable or locked (${stderrText || e.message || 'error'})`
        );
      }
    }

    if (!notFound || vaultExists()) {
      throw new Error(
        'Refusing to overwrite existing encrypted vault when Linux keyring key is missing'
      );
    }
    const masterKey = crypto.randomBytes(32);
    execFileSync(
      'secret-tool',
      ['store', '--label=TapBridge Master Key', 'service', SERVICE_NAME, 'account', ACCOUNT_NAME],
      { input: masterKey.toString('base64'), timeout: 5_000, stdio: ['pipe', 'pipe', 'pipe'] }
    );
    return masterKey;
  }
});

export const resolveDefaultMasterKeyProvider = (dataDir: string): MasterKeyProvider => {
  const envKey = process.env.TAPBRIDGE_MASTER_KEY?.trim();
  if (envKey) {
    delete process.env.TAPBRIDGE_MASTER_KEY;
    const buf = Buffer.from(envKey, 'hex');
    if (buf.length === 32) {
      return { name: 'env-master-key', loadOrCreateMasterKey: () => buf };
    }
    const b64 = Buffer.from(envKey, 'base64');
    if (b64.length === 32) {
      return { name: 'env-master-key', loadOrCreateMasterKey: () => b64 };
    }
    throw new Error('TAPBRIDGE_MASTER_KEY must be a 32-byte hex or base64 key');
  }

  const vaultPath = path.join(dataDir, 'secrets.vault.json');
  const vaultExists = () => fs.existsSync(vaultPath);

  switch (process.platform) {
    case 'win32':
      return createDpapiProvider(path.join(dataDir, 'master.dpapi'));
    case 'darwin':
      return createKeychainProvider(vaultExists);
    default:
      return createLibsecretProvider(vaultExists);
  }
};

/**
 * Encrypted local secret vault backed by an OS-protected 256-bit master key (DPAPI / Keychain / libsecret)
 * or an explicit MasterKeyProvider. Never writes permanent credentials in plaintext.
 */
export class SecureSecretStore {
  private readonly vaultPath: string;
  private readonly ephemeral: boolean;
  private readonly memoryEntries = new Map<string, string>();
  private masterKey: Buffer | null = null;
  private backendName = 'uninitialized';

  constructor(options: { dataDir: string; provider?: MasterKeyProvider; ephemeral?: boolean }) {
    this.vaultPath = path.join(options.dataDir, 'secrets.vault.json');
    this.ephemeral = Boolean(options.ephemeral);
    if (this.ephemeral) {
      this.masterKey = crypto.randomBytes(32);
      this.backendName = 'ephemeral-memory';
      return;
    }

    const provider = options.provider ?? resolveDefaultMasterKeyProvider(options.dataDir);
    this.masterKey = provider.loadOrCreateMasterKey();
    this.backendName = provider.name;
  }

  getBackendName(): string {
    return this.backendName;
  }

  private readVault(): VaultFile {
    if (this.ephemeral || !fs.existsSync(this.vaultPath)) {
      return { version: 1, entries: {} };
    }
    assertNotSymlink(this.vaultPath);
    const raw = fs.readFileSync(this.vaultPath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<VaultFile>;
    if (
      parsed.version !== 1 ||
      !parsed.entries ||
      typeof parsed.entries !== 'object' ||
      Array.isArray(parsed.entries)
    ) {
      throw new Error('Corrupted secret vault');
    }
    return { version: 1, entries: parsed.entries };
  }

  private writeVault(vault: VaultFile): void {
    if (this.ephemeral) return;
    fs.mkdirSync(path.dirname(this.vaultPath), { recursive: true, mode: 0o700 });
    assertNotSymlink(this.vaultPath);
    const tmp = `${this.vaultPath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
    fs.writeFileSync(tmp, JSON.stringify(vault, null, 2), { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(tmp, 0o600);
    } catch {
      // ignore on Windows
    }
    fs.renameSync(tmp, this.vaultPath);
  }

  private encryptValue(plaintext: string): { iv: string; tag: string; data: string } {
    if (!this.masterKey) throw new Error('Secret store is locked');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.masterKey, iv, { authTagLength: 16 });
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: encrypted.toString('base64')
    };
  }

  private decryptValue(entry: { iv: string; tag: string; data: string }): string {
    if (!this.masterKey) throw new Error('Secret store is locked');
    if (
      !entry ||
      typeof entry.iv !== 'string' ||
      typeof entry.tag !== 'string' ||
      typeof entry.data !== 'string'
    ) {
      throw new Error('Corrupted secret entry');
    }
    const iv = Buffer.from(entry.iv, 'base64');
    const tag = Buffer.from(entry.tag, 'base64');
    const ciphertext = Buffer.from(entry.data, 'base64');
    if (iv.length !== 12 || tag.length !== 16) {
      throw new Error('Invalid AES-GCM nonce or authentication tag length');
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.masterKey, iv, {
      authTagLength: 16
    });
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  }

  setSecret(key: string, plaintext: string): void {
    if (this.ephemeral) {
      this.memoryEntries.set(key, plaintext);
      return;
    }
    const vault = this.readVault();
    vault.entries[key] = this.encryptValue(plaintext);
    this.writeVault(vault);
  }

  getSecret(key: string): string | null {
    if (this.ephemeral) {
      return this.memoryEntries.get(key) ?? null;
    }
    const vault = this.readVault();
    const entry = vault.entries[key];
    if (!entry) return null;
    return this.decryptValue(entry);
  }

  deleteSecret(key: string): void {
    if (this.ephemeral) {
      this.memoryEntries.delete(key);
      return;
    }
    const vault = this.readVault();
    if (key in vault.entries) {
      delete vault.entries[key];
      this.writeVault(vault);
    }
  }
}
