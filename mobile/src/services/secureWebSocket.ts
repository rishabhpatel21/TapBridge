import {
  getNativeTlsWsModule,
  isExpoGoRuntime,
  NativeTapBridgeTlsWsModule
} from '../../modules/tapbridge-tls-ws/src';
import { PinFormat, SecureSocketError, SecureSocketErrorCode } from '../types/pairing';
import { isInsecureDevWsAllowed, isValidSpkiPin } from './qrParser';

export type SecureWebSocketOptions = {
  url: string;
  expectedPin: string;
  pinFormat?: PinFormat;
  timeoutMs?: number;
  allowInsecureDevWs?: boolean;
};

export interface SecureWebSocketClient {
  connect(): void;
  send(message: string): boolean;
  close(code?: number, reason?: string): void;
  isConnected(): boolean;

  onOpen(callback: () => void): void;
  onMessage(callback: (message: string) => void): void;
  onError(callback: (error: SecureSocketError) => void): void;
  onClose(callback: (code: number, reason: string) => void): void;
}

export type SecureWebSocketFactory = (options: SecureWebSocketOptions) => SecureWebSocketClient;

let testFactoryOverride: SecureWebSocketFactory | null = null;
let testNativeModuleOverride: NativeTapBridgeTlsWsModule | null = null;

export const setSecureWebSocketFactoryForTest = (factory: SecureWebSocketFactory | null): void => {
  testFactoryOverride = factory;
};

export const setNativeTlsWsModuleForTest = (mod: NativeTapBridgeTlsWsModule | null): void => {
  testNativeModuleOverride = mod;
};

export const getPinningRuntimeSupport = (): {
  supported: boolean;
  isExpoGo: boolean;
  reason?: string;
} => {
  const inExpoGo = isExpoGoRuntime();
  if (inExpoGo) {
    return {
      supported: false,
      isExpoGo: true,
      reason:
        'Expo Go does not support native TLS certificate pinning. Install the TapBridge Expo Development Build.'
    };
  }
  const mod = testNativeModuleOverride ?? getNativeTlsWsModule();
  if (!mod) {
    return {
      supported: false,
      isExpoGo: false,
      reason:
        'Native TLS pinning module (TapBridgeTlsWs) is unavailable in this binary. Rebuild with expo prebuild / EAS.'
    };
  }
  return { supported: true, isExpoGo: false };
};

export const formatWebSocketUrl = (
  scheme: 'ws' | 'wss',
  host: string,
  port: number
): string => {
  const trimmed = host.trim();
  const formattedHost =
    trimmed.includes(':') && !(trimmed.startsWith('[') && trimmed.endsWith(']'))
      ? `[${trimmed}]`
      : trimmed;
  return `${scheme}://${formattedHost}:${port}`;
};

export const mapSecureSocketErrorMessage = (error: SecureSocketError): string => {
  switch (error.code) {
    case 'CERTIFICATE_PIN_MISMATCH':
      return 'PC security identity has changed. Connection blocked.';
    case 'CERTIFICATE_EXPIRED':
      return 'PC server TLS certificate has expired. Restart TapBridge Desktop to renew it, then re-pair if required.';
    case 'CERTIFICATE_INVALID':
      return 'PC server TLS certificate is invalid or malformed.';
    case 'HOSTNAME_MISMATCH':
      return 'PC server certificate SAN does not match this IP address. Ensure TapBridge Desktop restarted after network changes.';
    case 'TLS_UNSUPPORTED':
      return error.message;
    case 'CONNECTION_TIMEOUT':
      return 'Timed out establishing a secure TLS connection to the PC.';
    case 'NETWORK_UNAVAILABLE':
      return 'Cannot reach the PC on your local network. Check Wi-Fi and firewall rules.';
    case 'TLS_HANDSHAKE_FAILED':
    default:
      return error.message || 'Secure TLS handshake failed.';
  }
};

class FailClosedClient implements SecureWebSocketClient {
  private errorCb: ((err: SecureSocketError) => void) | null = null;
  private closeCb: ((code: number, reason: string) => void) | null = null;

  constructor(private readonly err: SecureSocketError) {}

  connect(): void {
    queueMicrotask(() => {
      this.errorCb?.(this.err);
      this.closeCb?.(1008, this.err.message);
    });
  }
  send(): boolean {
    return false;
  }
  close(): void {}
  isConnected(): boolean {
    return false;
  }
  onOpen(): void {}
  onMessage(): void {}
  onError(cb: (error: SecureSocketError) => void): void {
    this.errorCb = cb;
  }
  onClose(cb: (code: number, reason: string) => void): void {
    this.closeCb = cb;
  }
}

class NativePinnedWebSocketClient implements SecureWebSocketClient {
  private static nextId = 1;
  private readonly connectionId = `tb_tls_${NativePinnedWebSocketClient.nextId++}_${Date.now()}`;
  private openCb: (() => void) | null = null;
  private messageCb: ((msg: string) => void) | null = null;
  private errorCb: ((err: SecureSocketError) => void) | null = null;
  private closeCb: ((code: number, reason: string) => void) | null = null;
  private subs: Array<{ remove: () => void }> = [];
  private errorCleanupTimer: ReturnType<typeof setTimeout> | null = null;
  private connected = false;
  private closed = false;

  constructor(
    private readonly nativeMod: NonNullable<ReturnType<typeof getNativeTlsWsModule>>,
    private readonly options: SecureWebSocketOptions
  ) {}

  connect(): void {
    if (this.closed) return;
    this.cleanupListeners();

    this.subs.push(
      this.nativeMod.addListener('onOpen', (ev) => {
        if (ev.connectionId !== this.connectionId || this.closed) return;
        this.connected = true;
        this.openCb?.();
      }),
      this.nativeMod.addListener('onMessage', (ev) => {
        if (ev.connectionId !== this.connectionId || this.closed || !this.connected) return;
        this.messageCb?.(ev.data);
      }),
      this.nativeMod.addListener('onError', (ev) => {
        if (ev.connectionId !== this.connectionId || this.closed) return;
        this.connected = false;
        const message = ev.message || 'TLS verification failed';
        this.errorCb?.({
          code: (ev.code as SecureSocketErrorCode) || 'TLS_HANDSHAKE_FAILED',
          message
        });
        if (!this.closed && !this.errorCleanupTimer) {
          this.errorCleanupTimer = setTimeout(() => {
            this.errorCleanupTimer = null;
            if (this.closed) return;
            this.closed = true;
            this.cleanupListeners();
            this.closeCb?.(1006, message);
          }, 50);
        }
      }),
      this.nativeMod.addListener('onClose', (ev) => {
        if (ev.connectionId !== this.connectionId || this.closed) return;
        this.connected = false;
        this.closed = true;
        this.cleanupListeners();
        this.closeCb?.(ev.code ?? 1006, ev.reason ?? '');
      })
    );

    this.nativeMod.connect(
      this.connectionId,
      this.options.url,
      this.options.expectedPin.trim(),
      this.options.timeoutMs ?? 12_000
    );
  }

  send(message: string): boolean {
    if (!this.connected || this.closed) return false;
    return this.nativeMod.send(this.connectionId, message);
  }

  close(code = 1000, reason = 'client_close'): void {
    if (this.closed) return;
    this.closed = true;
    this.connected = false;
    this.cleanupListeners();
    try {
      this.nativeMod.close(this.connectionId, code, reason);
    } catch {
      // ignore close failures
    }
  }

  isConnected(): boolean {
    return this.connected && !this.closed;
  }

  onOpen(callback: () => void): void {
    this.openCb = callback;
  }
  onMessage(callback: (message: string) => void): void {
    this.messageCb = callback;
  }
  onError(callback: (error: SecureSocketError) => void): void {
    this.errorCb = callback;
  }
  onClose(callback: (code: number, reason: string) => void): void {
    this.closeCb = callback;
  }

  private cleanupListeners(): void {
    if (this.errorCleanupTimer) {
      clearTimeout(this.errorCleanupTimer);
      this.errorCleanupTimer = null;
    }
    for (const sub of this.subs) {
      try {
        sub.remove();
      } catch {
        // ignore
      }
    }
    this.subs = [];
  }
}

class DevInsecureWebSocketClient implements SecureWebSocketClient {
  private ws: WebSocket | null = null;
  private openCb: (() => void) | null = null;
  private messageCb: ((msg: string) => void) | null = null;
  private errorCb: ((err: SecureSocketError) => void) | null = null;
  private closeCb: ((code: number, reason: string) => void) | null = null;
  private connected = false;

  constructor(private readonly url: string) {}

  connect(): void {
    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;
      ws.onopen = () => {
        this.connected = true;
        this.openCb?.();
      };
      ws.onmessage = (event) => {
        if (typeof event.data === 'string') {
          this.messageCb?.(event.data);
        }
      };
      ws.onerror = () => {
        this.connected = false;
        this.errorCb?.({
          code: 'NETWORK_UNAVAILABLE',
          message: 'Could not connect to explicit ws-dev endpoint.'
        });
      };
      ws.onclose = (ev) => {
        this.connected = false;
        this.closeCb?.(ev?.code ?? 1006, ev?.reason ?? '');
      };
    } catch (err) {
      this.errorCb?.({
        code: 'NETWORK_UNAVAILABLE',
        message: err instanceof Error ? err.message : 'Unable to open dev WebSocket'
      });
    }
  }

  send(message: string): boolean {
    if (!this.ws || !this.connected || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(message);
      return true;
    } catch {
      return false;
    }
  }

  close(code = 1000, reason = 'client_close'): void {
    this.connected = false;
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    try {
      ws.close(code, reason);
    } catch {
      // ignore
    }
  }

  isConnected(): boolean {
    return this.connected;
  }
  onOpen(callback: () => void): void {
    this.openCb = callback;
  }
  onMessage(callback: (message: string) => void): void {
    this.messageCb = callback;
  }
  onError(callback: (error: SecureSocketError) => void): void {
    this.errorCb = callback;
  }
  onClose(callback: (code: number, reason: string) => void): void {
    this.closeCb = callback;
  }
}

/**
 * Creates a TLS-pinned WebSocket client for wss:// URLs (failing closed if native pinning
 * is unavailable, such as in Expo Go) or an explicit dev-only ws:// client in __DEV__.
 */
export const createSecureWebSocketClient = (
  options: SecureWebSocketOptions
): SecureWebSocketClient => {
  if (testFactoryOverride) {
    return testFactoryOverride(options);
  }

  const normalizedUrl = options.url.trim();
  if (normalizedUrl.startsWith('ws://')) {
    if (!options.allowInsecureDevWs || !isInsecureDevWsAllowed()) {
      return new FailClosedClient({
        code: 'TLS_UNSUPPORTED',
        message: 'Plaintext ws:// connections are disabled. Enable TLS (wss://) on your PC.'
      });
    }
    return new DevInsecureWebSocketClient(normalizedUrl);
  }

  if (!normalizedUrl.startsWith('wss://')) {
    return new FailClosedClient({
      code: 'TLS_UNSUPPORTED',
      message: 'Unsupported WebSocket scheme; expected wss://.'
    });
  }

  if (options.pinFormat && options.pinFormat !== 'spki-sha256') {
    return new FailClosedClient({
      code: 'CERTIFICATE_INVALID',
      message: `Unsupported pin format (${options.pinFormat}).`
    });
  }

  if (!isValidSpkiPin(options.expectedPin)) {
    return new FailClosedClient({
      code: 'CERTIFICATE_INVALID',
      message: 'Missing or invalid SPKI SHA-256 pin for TLS connection.'
    });
  }

  const support = getPinningRuntimeSupport();
  if (!support.supported) {
    return new FailClosedClient({
      code: 'TLS_UNSUPPORTED',
      message:
        support.reason ||
        'Native TLS certificate pinning module is required. Expo Go fallback is blocked.'
    });
  }

  const mod = testNativeModuleOverride ?? getNativeTlsWsModule();
  if (!mod) {
    return new FailClosedClient({
      code: 'TLS_UNSUPPORTED',
      message: 'Native TLS pinning module unavailable.'
    });
  }

  return new NativePinnedWebSocketClient(mod, options);
};
