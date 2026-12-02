export type LaunchOutcome = 'accepted' | 'failed' | 'unknown';

export type PinFormat = 'spki-sha256';

export type SecureSocketErrorCode =
  | 'CERTIFICATE_PIN_MISMATCH'
  | 'CERTIFICATE_EXPIRED'
  | 'CERTIFICATE_INVALID'
  | 'HOSTNAME_MISMATCH'
  | 'TLS_HANDSHAKE_FAILED'
  | 'TLS_UNSUPPORTED'
  | 'CONNECTION_TIMEOUT'
  | 'NETWORK_UNAVAILABLE';

export type SecureSocketError = {
  code: SecureSocketErrorCode;
  message: string;
};

export type PairingQrPayload = {
  protocolVersion: number;
  ip: string;
  port: number;
  useTls: boolean;
  pcId: string;
  pcName: string;
  pinFormat: PinFormat;
  spkiPin: string;
  certFingerprint: string;
  sessionId: string;
  challenge: string;
  expiresAt: number;
};

export type PairingProgressStep =
  | 'idle'
  | 'scanning_qr'
  | 'validating_pc'
  | 'connecting_tls'
  | 'verifying_certificate'
  | 'requesting_approval'
  | 'waiting_approval'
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
  pinFormat: PinFormat;
  spkiPin: string;
  certFingerprint: string;
  deviceId: string;
  pairedAt: number;
  lastConnectedAt: number | null;
  lastVerifiedAt: number | null;
  credentialVersion: number;
};
