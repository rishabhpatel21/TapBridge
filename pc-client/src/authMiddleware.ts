import crypto from 'crypto';
import type { WebSocket } from 'ws';
import { DeviceRegistry, PairedDeviceRecord } from './deviceRegistry';

export type ConnectionAuthState = 'AUTHENTICATING' | 'AUTHENTICATED';

export type ConnectionContext = {
  state: ConnectionAuthState;
  inPairingMode?: boolean;
  ip: string;
  authNonce: string;
  nonceUsed: boolean;
  deviceId?: string;
  authTimer?: ReturnType<typeof setTimeout>;
  windowStart: number;
  messageCount: number;
  invalidCount: number;
};

export type AuthLimits = {
  authTimeoutMs: number;
  maxGlobalConnections: number;
  maxConnectionsPerIp: number;
  maxConnectionsPerDevice: number;
  maxAuthFailuresPerIp: number;
  authFailureWindowMs: number;
  rateLimitWindowMs: number;
  rateLimitMaxMessages: number;
  maxInvalidMessages: number;
};

export const normalizeClientIp = (raw: string): string => {
  const trimmed = raw.trim();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
};

export class AuthMiddleware {
  private readonly registry: DeviceRegistry;
  private readonly limits: AuthLimits;
  private readonly connections = new Map<WebSocket, ConnectionContext>();
  private readonly ipConnections = new Map<string, number>();
  private readonly deviceSockets = new Map<string, Set<WebSocket>>();
  private readonly ipAuthFailures = new Map<string, { windowStart: number; count: number }>();

  constructor(registry: DeviceRegistry, limits: Partial<AuthLimits> = {}) {
    this.registry = registry;
    this.limits = {
      authTimeoutMs: limits.authTimeoutMs ?? 15_000,
      maxGlobalConnections: limits.maxGlobalConnections ?? 24,
      maxConnectionsPerIp: limits.maxConnectionsPerIp ?? 8,
      maxConnectionsPerDevice: limits.maxConnectionsPerDevice ?? 3,
      maxAuthFailuresPerIp: limits.maxAuthFailuresPerIp ?? 10,
      authFailureWindowMs: limits.authFailureWindowMs ?? 60_000,
      rateLimitWindowMs: limits.rateLimitWindowMs ?? 10_000,
      rateLimitMaxMessages: limits.rateLimitMaxMessages ?? 80,
      maxInvalidMessages: limits.maxInvalidMessages ?? 5
    };
  }

  canAcceptConnection(ip: string): { ok: true } | { ok: false; reason: string } {
    const cleanIp = normalizeClientIp(ip);
    if (this.connections.size >= this.limits.maxGlobalConnections) {
      return { ok: false, reason: 'Too many connections' };
    }
    const perIp = this.ipConnections.get(cleanIp) ?? 0;
    if (perIp >= this.limits.maxConnectionsPerIp) {
      return { ok: false, reason: 'Too many connections from this address' };
    }
    return { ok: true };
  }

  registerConnection(
    socket: WebSocket,
    ip: string,
    onAuthTimeout: (socket: WebSocket) => void
  ): ConnectionContext {
    const cleanIp = normalizeClientIp(ip);
    const authNonce = crypto.randomBytes(32).toString('base64url');
    const ctx: ConnectionContext = {
      state: 'AUTHENTICATING',
      ip: cleanIp,
      authNonce,
      nonceUsed: false,
      windowStart: Date.now(),
      messageCount: 0,
      invalidCount: 0
    };

    ctx.authTimer = setTimeout(() => {
      if (ctx.state === 'AUTHENTICATING' && !ctx.inPairingMode) {
        onAuthTimeout(socket);
      }
    }, this.limits.authTimeoutMs);
    if (typeof ctx.authTimer.unref === 'function') {
      ctx.authTimer.unref();
    }

    this.connections.set(socket, ctx);
    this.ipConnections.set(cleanIp, (this.ipConnections.get(cleanIp) ?? 0) + 1);
    return ctx;
  }

  enterPairingMode(socket: WebSocket): void {
    const ctx = this.connections.get(socket);
    if (!ctx || ctx.state !== 'AUTHENTICATING') return;
    ctx.inPairingMode = true;
    if (ctx.authTimer) {
      clearTimeout(ctx.authTimer);
      ctx.authTimer = undefined;
    }
  }

  getContext(socket: WebSocket): ConnectionContext | undefined {
    return this.connections.get(socket);
  }

  isAuthenticated(socket: WebSocket): boolean {
    const ctx = this.connections.get(socket);
    if (!ctx || ctx.state !== 'AUTHENTICATED' || !ctx.deviceId) return false;
    const device = this.registry.getDevice(ctx.deviceId);
    return Boolean(device && !device.revoked);
  }

  getConnectedDeviceIds(): string[] {
    const active: string[] = [];
    for (const [deviceId, sockets] of this.deviceSockets.entries()) {
      if (sockets.size > 0) active.push(deviceId);
    }
    return active;
  }

  private recordAuthFailure(ip: string): void {
    const now = Date.now();
    const existing = this.ipAuthFailures.get(ip);
    if (!existing || now - existing.windowStart > this.limits.authFailureWindowMs) {
      this.ipAuthFailures.set(ip, { windowStart: now, count: 1 });
      return;
    }
    existing.count += 1;
  }

  private isIpAuthRateLimited(ip: string): boolean {
    const existing = this.ipAuthFailures.get(ip);
    if (!existing) return false;
    if (Date.now() - existing.windowStart > this.limits.authFailureWindowMs) {
      this.ipAuthFailures.delete(ip);
      return false;
    }
    return existing.count >= this.limits.maxAuthFailuresPerIp;
  }

  authenticate(
    socket: WebSocket,
    input: { deviceId: string; nonce: string; proof: string; certFingerprint: string }
  ):
    | { ok: true; device: PairedDeviceRecord }
    | { ok: false; code: 'rate_limited' | 'revoked' | 'auth_failed' | 'replay'; message: string } {
    const ctx = this.connections.get(socket);
    if (!ctx || ctx.state !== 'AUTHENTICATING') {
      return { ok: false, code: 'auth_failed', message: 'Authentication failed' };
    }

    if (this.isIpAuthRateLimited(ctx.ip)) {
      return { ok: false, code: 'rate_limited', message: 'Too many authentication attempts' };
    }

    if (ctx.nonceUsed || input.nonce !== ctx.authNonce) {
      ctx.nonceUsed = true;
      this.recordAuthFailure(ctx.ip);
      return { ok: false, code: 'replay', message: 'Authentication challenge expired or replayed' };
    }
    ctx.nonceUsed = true;

    const verified = this.registry.verifyProof({
      deviceId: input.deviceId,
      nonce: input.nonce,
      certFingerprint: input.certFingerprint,
      proofHex: input.proof
    });

    if (!verified.ok) {
      this.recordAuthFailure(ctx.ip);
      if (verified.reason === 'revoked') {
        return {
          ok: false,
          code: 'revoked',
          message: 'Access revoked by PC owner. Pair this device again to reconnect.'
        };
      }
      return { ok: false, code: 'auth_failed', message: 'Authentication failed' };
    }

    const existingSockets =
      this.deviceSockets.get(verified.device.deviceId) ?? new Set<WebSocket>();
    if (existingSockets.size >= this.limits.maxConnectionsPerDevice) {
      // Close the oldest connection for this device or reject.
      return {
        ok: false,
        code: 'rate_limited',
        message: 'Too many active sessions for this device'
      };
    }

    if (ctx.authTimer) {
      clearTimeout(ctx.authTimer);
      ctx.authTimer = undefined;
    }

    ctx.state = 'AUTHENTICATED';
    ctx.deviceId = verified.device.deviceId;
    existingSockets.add(socket);
    this.deviceSockets.set(verified.device.deviceId, existingSockets);
    const updated =
      this.registry.recordConnection(verified.device.deviceId, ctx.ip) ?? verified.device;

    return { ok: true, device: updated };
  }

  checkRateLimit(socket: WebSocket): boolean {
    const ctx = this.connections.get(socket);
    if (!ctx) return false;
    const now = Date.now();
    if (now - ctx.windowStart > this.limits.rateLimitWindowMs) {
      ctx.windowStart = now;
      ctx.messageCount = 0;
    }
    ctx.messageCount += 1;
    return ctx.messageCount <= this.limits.rateLimitMaxMessages;
  }

  recordInvalid(socket: WebSocket): boolean {
    const ctx = this.connections.get(socket);
    if (!ctx) return true;
    ctx.invalidCount += 1;
    return ctx.invalidCount >= this.limits.maxInvalidMessages;
  }

  disconnectDevice(deviceId: string, onNotify?: (socket: WebSocket) => void): number {
    const sockets = this.deviceSockets.get(deviceId);
    if (!sockets) return 0;
    let count = 0;
    for (const sock of Array.from(sockets)) {
      count += 1;
      // Synchronously revoke connection auth state before async TCP close completes.
      const ctx = this.connections.get(sock);
      if (ctx) {
        ctx.state = 'AUTHENTICATING';
        ctx.deviceId = undefined;
      }
      try {
        onNotify?.(sock);
      } catch {
        // ignore notify errors
      }
      try {
        sock.close(1008, 'Access revoked');
      } catch {
        // ignore close errors
      }
    }
    this.deviceSockets.delete(deviceId);
    return count;
  }

  unregisterConnection(socket: WebSocket): void {
    const ctx = this.connections.get(socket);
    if (!ctx) return;
    if (ctx.authTimer) {
      clearTimeout(ctx.authTimer);
      ctx.authTimer = undefined;
    }
    if (ctx.deviceId) {
      const set = this.deviceSockets.get(ctx.deviceId);
      if (set) {
        set.delete(socket);
        if (set.size === 0) this.deviceSockets.delete(ctx.deviceId);
      }
    }
    const perIp = (this.ipConnections.get(ctx.ip) ?? 1) - 1;
    if (perIp <= 0) this.ipConnections.delete(ctx.ip);
    else this.ipConnections.set(ctx.ip, perIp);
    this.connections.delete(socket);
  }
}
