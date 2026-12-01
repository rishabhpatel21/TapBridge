export type LaunchOutcome = 'accepted' | 'failed' | 'unknown';

export type PairingQrPayload = {
  protocolVersion: number;
  ip: string;
  port: number;
  useTls: boolean;
  pcId: string;
  pcName: string;
  certFingerprint: string;
  sessionId: string;
  challenge: string;
  expiresAt: number;
};

export type PairingProgressStep =
  | 'idle'
  | 'connecting'
  | 'verifying_identity'
  | 'requesting_approval'
  | 'waiting_approval'
  | 'approved'
  | 'saving_credentials'
  | 'completed'
  | 'rejected'
  | 'expired'
  | 'cancelled'
  | 'failed';

export type SavedPcRecord = {
  pcId: string;
  pcName: string;
  ip: string;
  port: number;
  useTls: boolean;
  certFingerprint: string;
  deviceId: string;
  pairedAt: number;
  lastConnectedAt: number | null;
  credentialVersion: number;
};
