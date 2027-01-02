import crypto from 'crypto';
import type { WebSocket } from 'ws';
import { DevicePlatform, DeviceRegistry, PairedDeviceRecord } from './deviceRegistry';
import {
  CODE_KDF_ITERATIONS,
  computeCodeProof,
  generateCodeSalt,
  generatePairingCode,
  proofsMatch
} from './codePairing';

export const PROTOCOL_VERSION = 3;
export const PIN_FORMAT = 'spki-sha256' as const;
export const DEFAULT_PAIRING_TTL_MS = 120_000;
export const MAX_PAIRING_ATTEMPTS = 5;

export type PairingState =
  | 'idle'
  | 'qr_generated'
  | 'pairing_requested'
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'expired'
  | 'cancelled'
  | 'paired';

export type PendingPairingRequest = {
  sessionId: string;
  deviceName: string;
  devicePlatform: DevicePlatform;
  deviceFingerprint: string;
  requestedAt: number;
  expiresAt: number;
  remoteIp?: string;
  rePairingStatus?: 'active' | 'revoked';
  /** Existing entries with the same name and platform but another fingerprint. */
  similarDevices?: SimilarDevice[];
};

export type SimilarDevice = {
  deviceId: string;
  name: string;
  lastConnectedAt: number | null;
  pairedAt: number;
};

const MAX_SIMILAR_DEVICES = 5;

export type PublicPairingStatus = {
  state: PairingState;
  sessionId?: string;
  qrPayload?: string;
  /** The code shown beside the QR so a phone can pair without scanning. */
  pairingCode?: string;
  expiresAt?: number;
  pcId?: string;
  pcName?: string;
  ip?: string;
  port?: number;
  tls?: boolean;
  certFingerprint?: string;
  spkiPin?: string;
  pinFormat?: 'spki-sha256';
  pendingRequest?: PendingPairingRequest;
  message?: string;
};

type InternalPairingSession = {
  sessionId: string;
  challenge: string;
  challengeUsed: boolean;
  state: PairingState;
  createdAt: number;
  expiresAt: number;
  attempts: number;
  qrPayload: string;
  code: string;
  codeSalt: string;
  pcId: string;
  pcName: string;
  ip: string;
  port: number;
  tls: boolean;
  certFingerprint: string;
  spkiPin: string;
  pendingRequest?: PendingPairingRequest;
  socket?: WebSocket;
  timer?: ReturnType<typeof setTimeout>;
};

const sanitizeDisplay = (value: string, fallback: string, maxLen = 80): string => {
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return (cleaned || fallback).slice(0, maxLen);
};

export class PairingManager {
  private activeSession: InternalPairingSession | null = null;
  private lastTerminalState: PublicPairingStatus = { state: 'idle' };
  private readonly registry: DeviceRegistry;
  private readonly onStateChange?: (status: PublicPairingStatus) => void;
  private readonly onExpiredSocket?: (socket: WebSocket, sessionId: string) => void;

  constructor(options: {
    registry: DeviceRegistry;
    onStateChange?: (status: PublicPairingStatus) => void;
    onExpiredSocket?: (socket: WebSocket, sessionId: string) => void;
  }) {
    this.registry = options.registry;
    this.onStateChange = options.onStateChange;
    this.onExpiredSocket = options.onExpiredSocket;
  }

  private clearTimer(session: InternalPairingSession | null): void {
    if (session?.timer) {
      clearTimeout(session.timer);
      session.timer = undefined;
    }
  }

  private toPublicStatus(session: InternalPairingSession | null): PublicPairingStatus {
    if (!session) return { ...this.lastTerminalState };
    return {
      state: session.state,
      sessionId: session.sessionId,
      qrPayload: session.state === 'qr_generated' ? session.qrPayload : undefined,
      pairingCode: session.state === 'qr_generated' ? session.code : undefined,
      expiresAt: session.expiresAt,
      pcId: session.pcId,
      pcName: session.pcName,
      ip: session.ip,
      port: session.port,
      tls: session.tls,
      certFingerprint: session.certFingerprint,
      spkiPin: session.spkiPin,
      pinFormat: PIN_FORMAT,
      pendingRequest: session.pendingRequest ? { ...session.pendingRequest } : undefined
    };
  }

  getStatus(): PublicPairingStatus {
    if (this.activeSession && Date.now() >= this.activeSession.expiresAt) {
      this.expireCurrentSession();
    }
    return this.toPublicStatus(this.activeSession);
  }

  private expireCurrentSession(): void {
    const session = this.activeSession;
    if (!session) return;
    if (
      session.state !== 'qr_generated' &&
      session.state !== 'pairing_requested' &&
      session.state !== 'pending_approval'
    ) {
      return;
    }
    this.clearTimer(session);
    session.state = 'expired';
    session.challengeUsed = true;
    const sock = session.socket;
    session.socket = undefined;
    this.lastTerminalState = {
      state: 'expired',
      sessionId: session.sessionId,
      message: 'Pairing session expired'
    };
    this.activeSession = null;
    if (sock && this.onExpiredSocket) {
      this.onExpiredSocket(sock, session.sessionId);
    }
    this.onStateChange?.(this.getStatus());
  }

  startSession(input: {
    ip: string;
    port: number;
    tls: boolean;
    pcId: string;
    pcName: string;
    certFingerprint: string;
    spkiPin: string;
    ttlMs?: number;
  }): PublicPairingStatus {
    if (this.activeSession) {
      this.cancelSession(this.activeSession.sessionId, true);
    }

    const ttlMs = Math.min(Math.max(input.ttlMs ?? DEFAULT_PAIRING_TTL_MS, 10_000), 600_000);
    const sessionId = crypto.randomBytes(16).toString('hex');
    const challenge = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    const expiresAt = now + ttlMs;

    const params = new URLSearchParams({
      v: String(PROTOCOL_VERSION),
      ip: input.ip,
      port: String(input.port),
      tls: input.tls ? '1' : '0',
      pcId: input.pcId,
      pcName: input.pcName,
      pinAlg: PIN_FORMAT,
      pin: input.spkiPin,
      fp: input.certFingerprint,
      sid: sessionId,
      chal: challenge,
      exp: String(expiresAt)
    });
    const qrPayload = `tapbridge://pair?${params.toString()}`;

    const session: InternalPairingSession = {
      sessionId,
      challenge,
      challengeUsed: false,
      state: 'qr_generated',
      createdAt: now,
      expiresAt,
      attempts: 0,
      qrPayload,
      code: generatePairingCode(),
      codeSalt: generateCodeSalt(),
      pcId: input.pcId,
      pcName: input.pcName,
      ip: input.ip,
      port: input.port,
      tls: input.tls,
      certFingerprint: input.certFingerprint,
      spkiPin: input.spkiPin
    };

    session.timer = setTimeout(() => {
      if (this.activeSession?.sessionId === sessionId) {
        this.expireCurrentSession();
      }
    }, ttlMs);
    if (typeof session.timer.unref === 'function') {
      session.timer.unref();
    }

    this.activeSession = session;
    this.lastTerminalState = { state: 'idle' };
    const status = this.toPublicStatus(session);
    this.onStateChange?.(status);
    return status;
  }

  submitRequest(input: {
    sessionId: string;
    challenge: string;
    protocolVersion: number;
    deviceName: string;
    devicePlatform: DevicePlatform;
    deviceFingerprint: string;
    socket?: WebSocket;
    remoteIp?: string;
  }): { ok: true; status: PublicPairingStatus } | { ok: false; code: string; message: string } {
    if (input.protocolVersion !== PROTOCOL_VERSION) {
      return {
        ok: false,
        code: 'unsupported_version',
        message: 'Unsupported pairing protocol version'
      };
    }

    const session = this.activeSession;
    if (!session || session.sessionId !== input.sessionId) {
      return { ok: false, code: 'invalid_session', message: 'Invalid or inactive pairing session' };
    }

    if (Date.now() >= session.expiresAt) {
      this.expireCurrentSession();
      return { ok: false, code: 'expired', message: 'Pairing session expired' };
    }

    if (session.challengeUsed || session.state !== 'qr_generated') {
      return {
        ok: false,
        code: 'challenge_used',
        message: 'Pairing challenge already used or pending approval'
      };
    }

    session.attempts += 1;
    if (session.attempts > MAX_PAIRING_ATTEMPTS) {
      this.cancelSession(session.sessionId);
      return { ok: false, code: 'rate_limited', message: 'Too many pairing attempts' };
    }

    const expectedBuf = Buffer.from(session.challenge, 'utf8');
    const actualBuf = Buffer.from(input.challenge, 'utf8');
    if (
      expectedBuf.length !== actualBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, actualBuf)
    ) {
      if (session.attempts >= MAX_PAIRING_ATTEMPTS) {
        this.cancelSession(session.sessionId);
      }
      return { ok: false, code: 'invalid_challenge', message: 'Invalid pairing challenge' };
    }

    return this.acceptRequest(session, input);
  }

  /** Parameters a phone needs to prove it knows the code. Public values, not secrets. */
  getCodeParams(): {
    sessionId: string;
    salt: string;
    iterations: number;
  } | null {
    const session = this.activeSession;
    if (!session || session.state !== 'qr_generated' || Date.now() >= session.expiresAt) {
      return null;
    }
    return {
      sessionId: session.sessionId,
      salt: session.codeSalt,
      iterations: CODE_KDF_ITERATIONS
    };
  }

  submitCodeRequest(input: {
    sessionId: string;
    proof: string;
    protocolVersion: number;
    deviceName: string;
    devicePlatform: DevicePlatform;
    deviceFingerprint: string;
    socket?: WebSocket;
    remoteIp?: string;
  }): { ok: true; status: PublicPairingStatus } | { ok: false; code: string; message: string } {
    if (input.protocolVersion !== PROTOCOL_VERSION) {
      return {
        ok: false,
        code: 'unsupported_version',
        message: 'Unsupported pairing protocol version'
      };
    }
    const session = this.activeSession;
    if (!session || session.sessionId !== input.sessionId) {
      return { ok: false, code: 'invalid_session', message: 'Invalid or inactive pairing session' };
    }
    if (Date.now() >= session.expiresAt) {
      this.expireCurrentSession();
      return { ok: false, code: 'expired', message: 'Pairing session expired' };
    }
    if (session.challengeUsed || session.state !== 'qr_generated') {
      return {
        ok: false,
        code: 'challenge_used',
        message: 'Pairing code already used or pending approval'
      };
    }

    session.attempts += 1;
    if (session.attempts > MAX_PAIRING_ATTEMPTS) {
      this.cancelSession(session.sessionId);
      return { ok: false, code: 'rate_limited', message: 'Too many pairing attempts' };
    }

    const expected = computeCodeProof({
      code: session.code,
      saltHex: session.codeSalt,
      iterations: CODE_KDF_ITERATIONS,
      spkiPin: session.spkiPin,
      sessionId: session.sessionId,
      deviceFingerprint: sanitizeDisplay(input.deviceFingerprint, 'unknown', 128)
    });
    if (!proofsMatch(expected, input.proof)) {
      if (session.attempts >= MAX_PAIRING_ATTEMPTS) {
        this.cancelSession(session.sessionId);
      }
      return { ok: false, code: 'invalid_code', message: 'That code is not correct' };
    }
    return this.acceptRequest(session, input);
  }

  private acceptRequest(
    session: InternalPairingSession,
    input: {
      deviceName: string;
      devicePlatform: DevicePlatform;
      deviceFingerprint: string;
      socket?: WebSocket;
      remoteIp?: string;
    }
  ): { ok: true; status: PublicPairingStatus } {
    const cleanFingerprint = sanitizeDisplay(input.deviceFingerprint, 'unknown', 128);
    const existingMatch = this.registry.findByFingerprint(cleanFingerprint);
    const similarDevices = existingMatch
      ? []
      : this.registry
          .findReplacementCandidates({
            name: sanitizeDisplay(input.deviceName, 'Mobile Device'),
            platform: input.devicePlatform,
            deviceFingerprint: cleanFingerprint
          })
          .slice(0, MAX_SIMILAR_DEVICES)
          .map((d) => ({
            deviceId: d.deviceId,
            name: d.name,
            lastConnectedAt: d.lastConnectedAt,
            pairedAt: d.pairedAt
          }));

    session.challengeUsed = true;
    session.state = 'pending_approval';
    session.socket = input.socket;
    session.pendingRequest = {
      sessionId: session.sessionId,
      deviceName: sanitizeDisplay(input.deviceName, 'Mobile Device'),
      devicePlatform: input.devicePlatform,
      deviceFingerprint: cleanFingerprint,
      requestedAt: Date.now(),
      expiresAt: session.expiresAt,
      remoteIp: input.remoteIp,
      rePairingStatus: existingMatch ? (existingMatch.revoked ? 'revoked' : 'active') : undefined,
      similarDevices: similarDevices.length > 0 ? similarDevices : undefined
    };

    const status = this.toPublicStatus(session);
    this.onStateChange?.(status);
    return { ok: true, status };
  }

  approveSession(
    sessionId: string,
    replaceDeviceId?: string
  ):
    | {
        ok: true;
        device: PairedDeviceRecord;
        credential: string;
        replacedPrevious: boolean;
        socket?: WebSocket;
      }
    | { ok: false; code: string; message: string } {
    const session = this.activeSession;
    if (!session || session.sessionId !== sessionId) {
      return { ok: false, code: 'invalid_session', message: 'Pairing session not found' };
    }
    if (Date.now() >= session.expiresAt) {
      this.expireCurrentSession();
      return { ok: false, code: 'expired', message: 'Pairing session expired' };
    }
    if (session.state !== 'pending_approval' || !session.pendingRequest) {
      return {
        ok: false,
        code: 'invalid_state',
        message: 'Pairing session is not pending approval'
      };
    }

    // Only entries offered to the owner for this request can be replaced.
    if (
      replaceDeviceId &&
      !session.pendingRequest.similarDevices?.some((d) => d.deviceId === replaceDeviceId)
    ) {
      return {
        ok: false,
        code: 'invalid_replace_target',
        message: 'That device cannot be replaced by this pairing request'
      };
    }

    this.clearTimer(session);
    session.state = 'approved';

    const { device, credential, replacedPrevious } = this.registry.upsertDeviceForPairing(
      {
        name: session.pendingRequest.deviceName,
        platform: session.pendingRequest.devicePlatform,
        deviceFingerprint: session.pendingRequest.deviceFingerprint,
        ip: session.pendingRequest.remoteIp
      },
      replaceDeviceId
    );

    const socket = session.socket;
    session.socket = undefined;
    session.state = 'paired';
    this.lastTerminalState = {
      state: 'paired',
      sessionId: session.sessionId,
      message: `${replacedPrevious ? 'Re-paired' : 'Paired'} ${device.name}`
    };
    this.activeSession = null;
    this.onStateChange?.(this.getStatus());

    return { ok: true, device, credential, replacedPrevious, socket };
  }

  rejectSession(sessionId: string): { ok: boolean; socket?: WebSocket } {
    const session = this.activeSession;
    if (!session || session.sessionId !== sessionId) {
      return { ok: false };
    }
    if (session.state !== 'pending_approval' && session.state !== 'qr_generated') {
      return { ok: false };
    }
    this.clearTimer(session);
    session.challengeUsed = true;
    session.state = 'rejected';
    const socket = session.socket;
    session.socket = undefined;
    this.lastTerminalState = {
      state: 'rejected',
      sessionId: session.sessionId,
      message: 'Pairing rejected by PC owner'
    };
    this.activeSession = null;
    this.onStateChange?.(this.getStatus());
    return { ok: true, socket };
  }

  cancelSession(sessionId?: string, silent = false): { ok: boolean; socket?: WebSocket } {
    const session = this.activeSession;
    if (!session) return { ok: false };
    if (sessionId && session.sessionId !== sessionId) return { ok: false };
    this.clearTimer(session);
    session.challengeUsed = true;
    session.state = 'cancelled';
    const socket = session.socket;
    session.socket = undefined;
    this.lastTerminalState = {
      state: 'cancelled',
      sessionId: session.sessionId,
      message: 'Pairing cancelled'
    };
    this.activeSession = null;
    if (!silent) {
      this.onStateChange?.(this.getStatus());
    }
    return { ok: true, socket };
  }

  handleSocketClosed(socket: WebSocket): void {
    if (this.activeSession?.socket === socket) {
      const sid = this.activeSession.sessionId;
      const wasPending = this.activeSession.state === 'pending_approval';
      this.activeSession.socket = undefined;
      if (wasPending) {
        this.cancelSession(sid);
      }
    }
  }

  dispose(): void {
    if (this.activeSession) {
      this.clearTimer(this.activeSession);
      this.activeSession.socket = undefined;
      this.activeSession = null;
    }
  }
}
