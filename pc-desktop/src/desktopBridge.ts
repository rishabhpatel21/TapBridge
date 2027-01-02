import QRCode from 'qrcode';

export type DesktopServerBridge = {
  sendControl: (
    msg: Record<string, unknown>
  ) => Promise<{ ok: boolean; data?: unknown; error?: string }>;
};

export type PairingSnapshot = {
  state: string;
  sessionId?: string;
  qrPayload?: string;
  pairingCode?: string;
  qrDataUrl?: string;
  expiresAt?: number;
  pcId?: string;
  pcName?: string;
  ip?: string;
  port?: number;
  tls?: boolean;
  certFingerprint?: string;
  spkiPin?: string;
  pinFormat?: 'spki-sha256';
  pendingRequest?: {
    sessionId: string;
    deviceName: string;
    devicePlatform: string;
    deviceFingerprint: string;
    requestedAt: number;
    expiresAt: number;
    remoteIp?: string;
    rePairingStatus?: 'active' | 'revoked';
    similarDevices?: Array<{
      deviceId: string;
      name: string;
      lastConnectedAt: number | null;
      pairedAt: number;
    }>;
  };
  message?: string;
};

export type DesktopStatePayload = {
  serverStatus: 'starting' | 'running' | 'error' | 'stopped';
  errorMessage?: string;
  pairing: PairingSnapshot;
  devices: Array<{
    deviceId: string;
    name: string;
    platform: string;
    deviceFingerprint: string;
    pairedAt: number;
    lastConnectedAt: number | null;
    revoked: boolean;
    revokedAt: number | null;
    credentialVersion: number;
    lastIp?: string;
  }>;
  connectedDeviceIds: string[];
  activity: Array<{
    id: string;
    ts: number;
    kind: string;
    message: string;
    deviceId?: string;
    deviceName?: string;
  }>;
  settings: {
    pcId: string;
    pcName: string;
    certFingerprint: string;
    spkiPin: string;
    pinFormat: 'spki-sha256';
    transportMode: 'wss' | 'ws-dev';
    pairingEnabled: boolean;
    pairingTtlMs: number;
    systemActions: {
      media: boolean;
      volume: boolean;
      power: boolean;
      apps: boolean;
      windows: boolean;
    };
    obs: { enabled: boolean; port: number; hasPassword: boolean };
    maxConnectionsPerDevice: number;
    maxGlobalConnections: number;
    secretStorageBackend: string;
    port: number;
    ips: string[];
  };
};

export const enrichStateWithQr = async (
  rawState: DesktopStatePayload,
  qrGenerator: (text: string) => Promise<string> = (text) =>
    QRCode.toDataURL(text, { margin: 1, width: 240 })
): Promise<DesktopStatePayload> => {
  const pairing = { ...rawState.pairing };
  if (pairing.state === 'qr_generated' && pairing.qrPayload) {
    try {
      pairing.qrDataUrl = await qrGenerator(pairing.qrPayload);
    } catch {
      pairing.qrDataUrl = undefined;
    }
  } else {
    pairing.qrDataUrl = undefined;
  }
  return {
    ...rawState,
    pairing
  };
};

/**
 * Guards pairing approval/rejection actions against duplicate concurrent clicks and invalid IDs.
 */
export class PairingActionGuard {
  private inFlightSessionId: string | null = null;

  async runOnce<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    if (typeof sessionId !== 'string' || !sessionId.trim()) {
      throw new Error('Invalid pairing session ID');
    }
    if (this.inFlightSessionId === sessionId) {
      throw new Error('Pairing action already in progress');
    }
    this.inFlightSessionId = sessionId;
    try {
      return await fn();
    } finally {
      this.inFlightSessionId = null;
    }
  }
}

export const validateDeviceId = (deviceId: unknown): string => {
  if (typeof deviceId !== 'string' || !/^dev_[a-f0-9]{16}$/i.test(deviceId.trim())) {
    throw new Error('Invalid device ID');
  }
  return deviceId.trim();
};

export const validateSessionId = (sessionId: unknown): string => {
  if (typeof sessionId !== 'string' || !/^[a-f0-9]{32}$/i.test(sessionId.trim())) {
    throw new Error('Invalid pairing session ID');
  }
  return sessionId.trim();
};

export const clampPairingTtlMs = (raw: unknown): number | undefined => {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    throw new Error('Invalid pairing TTL');
  }
  return Math.min(Math.max(Math.round(raw), 30_000), 600_000);
};

export const isSafeQrDataUrl = (url: unknown): url is string =>
  typeof url === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(url);

export const validateDeviceRenameInput = (
  deviceId: string,
  name: string
): { deviceId: string; name: string } => {
  const validId = validateDeviceId(deviceId);
  if (typeof name !== 'string') {
    throw new Error('Invalid device name');
  }
  const cleaned = name.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!cleaned || cleaned.length > 80) {
    throw new Error('Device name must be between 1 and 80 characters');
  }
  return { deviceId: validId, name: cleaned };
};
