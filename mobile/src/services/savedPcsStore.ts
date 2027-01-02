import { SavedPcRecord } from '../types/pairing';
import { secureCredentialStore } from './secureCredentialStore';

export type AsyncStorageBackend = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

const getDefaultAsyncStorage = (): AsyncStorageBackend => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('@react-native-async-storage/async-storage');
  return (mod.default ?? mod) as AsyncStorageBackend;
};

const defaultBackend: AsyncStorageBackend = {
  getItem: (key) => getDefaultAsyncStorage().getItem(key),
  setItem: (key, value) => getDefaultAsyncStorage().setItem(key, value),
  removeItem: (key) => getDefaultAsyncStorage().removeItem(key)
};

export const SAVED_PCS_STORAGE_KEY = 'tapbridge_saved_pcs_v2';
export const ACTIVE_PC_ID_STORAGE_KEY = 'tapbridge_active_pc_id_v2';
export const LEGACY_CONNECTION_STORAGE_KEY = 'tapbridge_connection_v1';

const sanitizeRecord = (raw: unknown): SavedPcRecord | null => {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.pcId !== 'string' ||
    !obj.pcId.trim() ||
    typeof obj.pcName !== 'string' ||
    !obj.pcName.trim() ||
    typeof obj.ip !== 'string' ||
    !obj.ip.trim() ||
    typeof obj.port !== 'number' ||
    !Number.isInteger(obj.port) ||
    obj.port < 1 ||
    obj.port > 65535 ||
    typeof obj.useTls !== 'boolean' ||
    typeof obj.certFingerprint !== 'string' ||
    !obj.certFingerprint.trim() ||
    typeof obj.deviceId !== 'string' ||
    !obj.deviceId.trim()
  ) {
    return null;
  }
  return {
    pcId: obj.pcId.trim(),
    pcName: obj.pcName.trim(),
    ip: obj.ip.trim(),
    port: obj.port,
    useTls: obj.useTls,
    pinFormat: obj.pinFormat === 'spki-sha256' ? 'spki-sha256' : 'spki-sha256',
    spkiPin: typeof obj.spkiPin === 'string' ? obj.spkiPin.trim() : '',
    certFingerprint: obj.certFingerprint.trim().toUpperCase(),
    deviceId: obj.deviceId.trim(),
    pairedAt: typeof obj.pairedAt === 'number' ? obj.pairedAt : Date.now(),
    lastConnectedAt: typeof obj.lastConnectedAt === 'number' ? obj.lastConnectedAt : null,
    lastVerifiedAt: typeof obj.lastVerifiedAt === 'number' ? obj.lastVerifiedAt : null,
    credentialVersion: typeof obj.credentialVersion === 'number' ? obj.credentialVersion : 1
  };
};

const sortPcs = (records: SavedPcRecord[]): SavedPcRecord[] =>
  [...records].sort(
    (a, b) => (b.lastConnectedAt ?? b.pairedAt) - (a.lastConnectedAt ?? a.pairedAt)
  );

/**
 * Saved PCs that a fresh pairing probably replaces: a different PC ID at the
 * same address, which happens when the PC's identity was reset. The user
 * decides whether to remove them.
 */
export const findSupersededPcs = (
  saved: SavedPcRecord[],
  paired: Pick<SavedPcRecord, 'pcId' | 'ip' | 'port'>
): SavedPcRecord[] =>
  saved.filter(
    (item) => item.pcId !== paired.pcId && item.ip === paired.ip && item.port === paired.port
  );

/**
 * Forgets each PC in turn. If one removal fails, the rest are skipped. The
 * returned list is the current one minus what was really removed, so it never
 * depends on a storage read that could fail too.
 */
export const removeSupersededPcs = async (
  current: SavedPcRecord[],
  superseded: SavedPcRecord[],
  store: Pick<ReturnType<typeof createSavedPcsStore>, 'forgetPc'> = savedPcsStore
): Promise<{ ok: boolean; saved: SavedPcRecord[] }> => {
  const removed = new Set<string>();
  const remaining = () => current.filter((item) => !removed.has(item.pcId));
  for (const item of superseded) {
    try {
      await store.forgetPc(item.pcId);
    } catch {
      return { ok: false, saved: remaining() };
    }
    removed.add(item.pcId);
  }
  return { ok: true, saved: remaining() };
};

export type LegacyMigrationResult = {
  migrated: boolean;
  legacyHost?: string;
  legacyPort?: number;
};

export const createSavedPcsStore = (
  storage: AsyncStorageBackend = defaultBackend,
  credStore: Pick<typeof secureCredentialStore, 'deletePcCredential'> = secureCredentialStore
) => {
  const parseSavedPcs = (raw: string | null): SavedPcRecord[] => {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const cleaned = parsed
        .map(sanitizeRecord)
        .filter((item): item is SavedPcRecord => Boolean(item));
      return sortPcs(cleaned);
    } catch {
      // Unreadable stored text is treated as empty so it can be replaced.
      return [];
    }
  };

  // For display: a failed read shows an empty list.
  const loadSavedPcs = async (): Promise<SavedPcRecord[]> => {
    try {
      return parseSavedPcs(await storage.getItem(SAVED_PCS_STORAGE_KEY));
    } catch {
      return [];
    }
  };

  // For changes: a failed read rejects, so an empty list is never written back
  // over records that are still stored.
  const loadSavedPcsForUpdate = async (): Promise<SavedPcRecord[]> =>
    parseSavedPcs(await storage.getItem(SAVED_PCS_STORAGE_KEY));

  const persist = async (records: SavedPcRecord[]): Promise<SavedPcRecord[]> => {
    const sorted = sortPcs(
      records.map(sanitizeRecord).filter((item): item is SavedPcRecord => Boolean(item))
    );
    await storage.setItem(SAVED_PCS_STORAGE_KEY, JSON.stringify(sorted));
    return sorted;
  };

  return {
    loadSavedPcs,

    async savePcRecord(record: SavedPcRecord): Promise<SavedPcRecord[]> {
      const existing = await loadSavedPcsForUpdate();
      const filtered = existing.filter((item) => item.pcId !== record.pcId);
      return persist([record, ...filtered]);
    },

    async updateSavedPc(
      pcId: string,
      patch: Partial<
        Pick<
          SavedPcRecord,
          | 'pcName'
          | 'ip'
          | 'port'
          | 'useTls'
          | 'pinFormat'
          | 'spkiPin'
          | 'certFingerprint'
          | 'deviceId'
          | 'lastConnectedAt'
          | 'lastVerifiedAt'
          | 'credentialVersion'
        >
      >
    ): Promise<SavedPcRecord[]> {
      const existing = await loadSavedPcsForUpdate();
      const updated = existing.map((item) =>
        item.pcId === pcId
          ? {
              ...item,
              ...patch
            }
          : item
      );
      return persist(updated);
    },

    async removeSavedPcRecord(pcId: string): Promise<SavedPcRecord[]> {
      const existing = await loadSavedPcsForUpdate();
      const filtered = existing.filter((item) => item.pcId !== pcId);
      return persist(filtered);
    },

    async getActivePcId(): Promise<string | null> {
      try {
        const value = await storage.getItem(ACTIVE_PC_ID_STORAGE_KEY);
        return value && value.trim() ? value.trim() : null;
      } catch {
        return null;
      }
    },

    async setActivePcId(pcId: string | null): Promise<void> {
      if (!pcId) {
        await storage.removeItem(ACTIVE_PC_ID_STORAGE_KEY);
        return;
      }
      await storage.setItem(ACTIVE_PC_ID_STORAGE_KEY, pcId);
    },

    async forgetPc(pcId: string): Promise<SavedPcRecord[]> {
      // Change the list first. If it cannot be read or written, nothing else has
      // been touched, so a failure means the PC is still fully saved.
      const existing = await loadSavedPcsForUpdate();
      const saved = await persist(existing.filter((item) => item.pcId !== pcId));
      // Cleanup after the PC is gone: a failure here leaves only an unused secret.
      await credStore.deletePcCredential(pcId);
      try {
        if ((await this.getActivePcId()) === pcId) await this.setActivePcId(null);
      } catch {
        // The caller picks the next active PC.
      }
      return saved;
    },

    async migrateLegacyConnectionStorage(): Promise<LegacyMigrationResult> {
      try {
        const raw = await storage.getItem(LEGACY_CONNECTION_STORAGE_KEY);
        if (!raw) return { migrated: false };
        let legacyHost: string | undefined;
        let legacyPort: number | undefined;
        try {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          if (typeof parsed.host === 'string' && parsed.host.trim()) {
            legacyHost = parsed.host.trim();
          }
          if (typeof parsed.port === 'number' && Number.isInteger(parsed.port)) {
            legacyPort = parsed.port;
          }
        } catch {
          // ignore malformed legacy JSON, still purge it
        }
        await storage.removeItem(LEGACY_CONNECTION_STORAGE_KEY);
        return { migrated: true, legacyHost, legacyPort };
      } catch {
        return { migrated: false };
      }
    }
  };
};

export const savedPcsStore = createSavedPcsStore();
