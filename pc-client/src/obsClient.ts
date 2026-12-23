import crypto from 'crypto';
import WebSocket from 'ws';

/**
 * Minimal obs-websocket v5 client (built into OBS 28 and newer). It only talks to OBS on this PC
 * (127.0.0.1), authenticates with the optional WebSocket password, and sends one request at a
 * time per call, matched to its reply by requestId. Reconnecting is the caller's job.
 */
export const OBS_DEFAULT_PORT = 4455;
export const OBS_REQUEST_TIMEOUT_MS = 5_000;
export const OBS_CONNECT_TIMEOUT_MS = 5_000;
export const OBS_AUTH_FAILED_CLOSE_CODE = 4009;
const OBS_SUBPROTOCOL = 'obswebsocket.json';
const OBS_RPC_VERSION = 1;
const OBS_HOST = '127.0.0.1';

const OP_HELLO = 0;
const OP_IDENTIFY = 1;
const OP_IDENTIFIED = 2;
const OP_REQUEST = 6;
const OP_REQUEST_RESPONSE = 7;

const sha256Base64 = (value: string): string =>
  crypto.createHash('sha256').update(value).digest('base64');

/** base64(sha256(base64(sha256(password + salt)) + challenge)), as the obs-websocket doc defines. */
export const computeObsAuth = (password: string, salt: string, challenge: string): string =>
  sha256Base64(sha256Base64(password + salt) + challenge);

/** OBS wants a password and got none, or the wrong one. */
export class ObsAuthError extends Error {}

/**
 * A request went out but OBS never confirmed it: the reply timed out or the connection dropped
 * while it was waiting. The action may or may not have happened. A clear refusal is not this.
 */
export class ObsUnconfirmedError extends Error {}

export type ObsClientOptions = {
  port: number;
  password?: string;
  requestTimeoutMs?: number;
  connectTimeoutMs?: number;
};

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

type Frame = { op: number; d?: Record<string, unknown> };

export class ObsClient {
  private socket: WebSocket | null = null;
  private identified = false;
  private nextId = 1;
  private readonly pending = new Map<string, Pending>();

  constructor(private readonly opts: ObsClientOptions) {}

  get connected(): boolean {
    return this.identified && this.socket?.readyState === WebSocket.OPEN;
  }

  connect(): Promise<void> {
    this.close();
    const timeoutMs = this.opts.connectTimeoutMs ?? OBS_CONNECT_TIMEOUT_MS;
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const socket = new WebSocket(`ws://${OBS_HOST}:${this.opts.port}`, OBS_SUBPROTOCOL);
      this.socket = socket;
      const fail = (error: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.terminate();
        reject(error);
      };
      const timer = setTimeout(() => fail(new Error('OBS connection timed out')), timeoutMs);

      socket.on('error', (error) => fail(new Error(`OBS connection failed: ${error.message}`)));
      socket.on('close', (code) => {
        // A socket replaced by a newer connect() must not disturb the new one.
        if (this.socket === socket) {
          this.identified = false;
          this.failPending(new ObsUnconfirmedError('OBS connection closed'));
        }
        if (code === OBS_AUTH_FAILED_CLOSE_CODE)
          fail(new ObsAuthError('OBS authentication failed'));
        else fail(new Error('OBS closed the connection'));
      });
      socket.on('message', (raw) => {
        let frame: Frame;
        try {
          frame = JSON.parse(raw.toString()) as Frame;
        } catch {
          return;
        }
        if (frame.op === OP_HELLO) {
          const identify = this.buildIdentify(frame.d ?? {});
          if (identify instanceof Error) return fail(identify);
          socket.send(JSON.stringify({ op: OP_IDENTIFY, d: identify }));
        } else if (frame.op === OP_IDENTIFIED) {
          this.identified = true;
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve();
          }
        } else if (frame.op === OP_REQUEST_RESPONSE) {
          this.handleResponse(frame.d ?? {});
        }
      });
    });
  }

  request<T = Record<string, unknown>>(type: string, data?: object): Promise<T> {
    const socket = this.socket;
    if (!this.connected || !socket) return Promise.reject(new Error('OBS is not connected'));
    const requestId = String(this.nextId++);
    const timeoutMs = this.opts.requestTimeoutMs ?? OBS_REQUEST_TIMEOUT_MS;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new ObsUnconfirmedError(`OBS request ${type} timed out`));
      }, timeoutMs);
      this.pending.set(requestId, { resolve: resolve as (v: unknown) => void, reject, timer });
      const d: Record<string, unknown> = { requestType: type, requestId };
      if (data !== undefined) d.requestData = data;
      socket.send(JSON.stringify({ op: OP_REQUEST, d }), (error) => {
        if (!error) return;
        clearTimeout(timer);
        this.pending.delete(requestId);
        reject(new Error(`OBS request ${type} could not be sent`));
      });
    });
  }

  close(): void {
    const socket = this.socket;
    this.socket = null;
    this.identified = false;
    this.failPending(new ObsUnconfirmedError('OBS connection closed'));
    if (socket && socket.readyState !== WebSocket.CLOSED) socket.terminate();
  }

  private buildIdentify(hello: Record<string, unknown>): Record<string, unknown> | Error {
    const identify: Record<string, unknown> = { rpcVersion: OBS_RPC_VERSION };
    const auth = hello.authentication as { challenge?: unknown; salt?: unknown } | undefined;
    if (!auth) return identify;
    if (!this.opts.password) return new ObsAuthError('OBS needs a WebSocket password');
    if (typeof auth.challenge !== 'string' || typeof auth.salt !== 'string') {
      return new Error('OBS sent an invalid authentication challenge');
    }
    identify.authentication = computeObsAuth(this.opts.password, auth.salt, auth.challenge);
    return identify;
  }

  private handleResponse(d: Record<string, unknown>): void {
    const id = typeof d.requestId === 'string' ? d.requestId : '';
    const entry = this.pending.get(id);
    if (!entry) return;
    this.pending.delete(id);
    clearTimeout(entry.timer);
    const status = d.requestStatus as { result?: boolean; comment?: string } | undefined;
    if (status?.result) {
      entry.resolve(d.responseData ?? {});
    } else {
      const reason = typeof status?.comment === 'string' ? status.comment : 'request failed';
      entry.reject(new Error(`OBS ${String(d.requestType)} failed: ${reason}`));
    }
  }

  private failPending(error: Error): void {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    this.pending.clear();
  }
}
