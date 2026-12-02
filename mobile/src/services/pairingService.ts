import {
  PairingProgressStep,
  PairingQrPayload,
  SavedPcRecord,
  SecureSocketError
} from '../types/pairing';
import { ServerMessage } from '../types/ws';
import { isInsecureDevWsAllowed } from './qrParser';
import { savedPcsStore } from './savedPcsStore';
import { secureCredentialStore } from './secureCredentialStore';
import {
  createSecureWebSocketClient,
  formatWebSocketUrl,
  mapSecureSocketErrorMessage,
  SecureWebSocketClient,
  SecureWebSocketOptions
} from './secureWebSocket';

export type PairingServiceDeps = {
  createSocket?: (options: SecureWebSocketOptions) => SecureWebSocketClient;
  credStore?: Pick<
    typeof secureCredentialStore,
    'savePcCredential' | 'getOrCreateDeviceFingerprint'
  >;
  pcStore?: Pick<typeof savedPcsStore, 'savePcRecord' | 'setActivePcId'>;
  now?: () => number;
};

export type PairWithPcOptions = {
  qr: PairingQrPayload;
  deviceName: string;
  devicePlatform: 'android' | 'ios' | 'unknown';
  onStep?: (step: PairingProgressStep, message?: string) => void;
};

export type PairWithPcResult =
  | { ok: true; pcRecord: SavedPcRecord }
  | {
      ok: false;
      step: 'rejected' | 'expired' | 'cancelled' | 'failed';
      errorCode?: SecureSocketError['code'];
      message: string;
    };

export type PairingHandle = {
  promise: Promise<PairWithPcResult>;
  cancel: () => void;
};

export const startPairingWithPc = (
  options: PairWithPcOptions,
  deps: PairingServiceDeps = {}
): PairingHandle => {
  const createSocket = deps.createSocket ?? createSecureWebSocketClient;
  const credStore = deps.credStore ?? secureCredentialStore;
  const pcStore = deps.pcStore ?? savedPcsStore;
  const now = deps.now ?? Date.now;

  let cancelled = false;
  let settled = false;
  let client: SecureWebSocketClient | null = null;
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  let resolveOuter!: (result: PairWithPcResult) => void;

  const notify = (step: PairingProgressStep, message?: string) => {
    options.onStep?.(step, message);
  };

  const cleanup = () => {
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    if (client) {
      client.onOpen(() => {});
      client.onMessage(() => {});
      client.onError(() => {});
      client.onClose(() => {});
      try {
        client.close(1000, 'pairing_finished');
      } catch {
        // ignore close errors
      }
      client = null;
    }
  };

  const finish = (result: PairWithPcResult) => {
    if (settled) return;
    settled = true;
    cleanup();
    resolveOuter(result);
  };

  const promise = new Promise<PairWithPcResult>((resolve) => {
    resolveOuter = resolve;

    notify('validating_pc', `Validating pairing details for ${options.qr.pcName}...`);

    if (!options.qr.useTls && !isInsecureDevWsAllowed()) {
      const msg =
        'Unencrypted ws:// pairing is blocked in production builds. Enable wss:// on TapBridge Desktop.';
      notify('failed', msg);
      finish({ ok: false, step: 'failed', errorCode: 'TLS_UNSUPPORTED', message: msg });
      return;
    }

    if (now() >= options.qr.expiresAt) {
      const msg = 'Pairing code has expired. Generate a new QR code on your PC.';
      notify('expired', msg);
      finish({ ok: false, step: 'expired', message: msg });
      return;
    }

    const scheme = options.qr.useTls ? 'wss' : 'ws';
    const url = formatWebSocketUrl(scheme, options.qr.ip, options.qr.port);
    notify(
      'connecting_tls',
      options.qr.useTls
        ? `Establishing secure TLS connection to ${options.qr.pcName}...`
        : `Connecting to dev ws:// endpoint (${url})...`
    );
    if (options.qr.useTls) {
      notify('verifying_certificate', 'Verifying PC certificate against QR SPKI pin...');
    }

    client = createSocket({
      url,
      expectedPin: options.qr.spkiPin,
      pinFormat: options.qr.pinFormat,
      timeoutMs: 12_000,
      allowInsecureDevWs: !options.qr.useTls
    });

    const remainingMs = Math.max(5_000, Math.min(options.qr.expiresAt - now() + 5_000, 180_000));
    timeoutId = setTimeout(() => {
      const msg = 'Pairing timed out before the PC owner approved.';
      notify('expired', msg);
      finish({ ok: false, step: 'expired', message: msg });
    }, remainingMs);

    let tlsHandshakeVerified = false;
    let pairingRequestSent = false;

    client.onOpen(() => {
      if (cancelled || settled) return;
      tlsHandshakeVerified = true;
      notify(
        'verifying_certificate',
        options.qr.useTls
          ? 'PC certificate verified. Confirming PC session...'
          : 'Dev WebSocket open (unencrypted ws-dev mode).'
      );
    });

    client.onError((socketErr) => {
      if (cancelled || settled) return;
      const friendly = mapSecureSocketErrorMessage(socketErr);
      notify('failed', friendly);
      finish({
        ok: false,
        step: 'failed',
        errorCode: socketErr.code,
        message: friendly
      });
    });

    client.onClose((_code, reason) => {
      if (cancelled || settled) return;
      const suffix = reason ? `: ${reason}` : '';
      const message = `Connection closed before pairing completed${suffix}.`;
      notify('failed', message);
      finish({ ok: false, step: 'failed', message });
    });

    client.onMessage(async (raw) => {
      if (cancelled || settled) return;
      if (!tlsHandshakeVerified) {
        const msg = 'Security violation: message received before TLS handshake verification.';
        notify('failed', msg);
        finish({ ok: false, step: 'failed', errorCode: 'TLS_HANDSHAKE_FAILED', message: msg });
        return;
      }

      let msg: ServerMessage;
      try {
        msg = JSON.parse(raw) as ServerMessage;
      } catch {
        return;
      }

      if (msg.type === 'connection.status') {
        if (options.qr.useTls && msg.payload.transport !== 'wss') {
          const message = 'Security error: PC refused encrypted TLS transport.';
          notify('failed', message);
          finish({ ok: false, step: 'failed', errorCode: 'TLS_UNSUPPORTED', message });
          return;
        }
        if (
          msg.payload.pcId !== options.qr.pcId ||
          msg.payload.spkiPin !== options.qr.spkiPin
        ) {
          const message = 'PC security identity has changed. Connection blocked.';
          notify('failed', message);
          finish({
            ok: false,
            step: 'failed',
            errorCode: 'CERTIFICATE_PIN_MISMATCH',
            message
          });
          return;
        }

        if (!pairingRequestSent) {
          pairingRequestSent = true;
          notify('requesting_approval', `Sending pairing request to ${options.qr.pcName}...`);
          const deviceFingerprint = await credStore.getOrCreateDeviceFingerprint();
          if (cancelled || settled || !client) return;
          const sent = client.send(
            JSON.stringify({
              type: 'pairing.request',
              payload: {
                protocolVersion: 3,
                sessionId: options.qr.sessionId,
                challenge: options.qr.challenge,
                deviceName: options.deviceName.trim() || 'Mobile Device',
                devicePlatform: options.devicePlatform,
                deviceFingerprint
              }
            })
          );
          if (!sent) {
            const errMsg = 'Failed to send pairing request over secure socket.';
            notify('failed', errMsg);
            finish({ ok: false, step: 'failed', message: errMsg });
          }
        }
        return;
      }

      if (msg.type === 'pairing.status') {
        if (msg.payload.sessionId !== options.qr.sessionId) return;
        notify(
          'waiting_approval',
          msg.payload.message ?? `Waiting for approval on ${options.qr.pcName}...`
        );
        return;
      }

      if (msg.type === 'pairing.complete') {
        if (
          msg.payload.sessionId !== options.qr.sessionId ||
          msg.payload.pcId !== options.qr.pcId ||
          msg.payload.spkiPin !== options.qr.spkiPin
        ) {
          const errMsg = 'Security error: pairing response failed PC identity verification.';
          notify('failed', errMsg);
          finish({
            ok: false,
            step: 'failed',
            errorCode: 'CERTIFICATE_PIN_MISMATCH',
            message: errMsg
          });
          return;
        }

        notify('saving_credentials', 'Saving device credential & trusted pin in OS SecureStore...');
        const verifiedAt = now();
        try {
          await credStore.savePcCredential(msg.payload.pcId, {
            credential: msg.payload.credential,
            pinFormat: 'spki-sha256',
            spkiPin: msg.payload.spkiPin,
            certFingerprint: msg.payload.certFingerprint.trim().toUpperCase(),
            deviceId: msg.payload.deviceId
          });
          const record: SavedPcRecord = {
            pcId: msg.payload.pcId,
            pcName: msg.payload.pcName || options.qr.pcName,
            ip: options.qr.ip,
            port: options.qr.port,
            useTls: options.qr.useTls,
            pinFormat: 'spki-sha256',
            spkiPin: msg.payload.spkiPin,
            certFingerprint: msg.payload.certFingerprint.trim().toUpperCase(),
            deviceId: msg.payload.deviceId,
            pairedAt: verifiedAt,
            lastConnectedAt: null,
            lastVerifiedAt: options.qr.useTls ? verifiedAt : null,
            credentialVersion: 1
          };
          await pcStore.savePcRecord(record);
          await pcStore.setActivePcId(record.pcId);
          notify('completed', `Paired securely with ${record.pcName}.`);
          finish({ ok: true, pcRecord: record });
        } catch (err) {
          const message =
            err instanceof Error
              ? `Failed to store credential securely: ${err.message}`
              : 'Failed to store credential securely on this device.';
          notify('failed', message);
          finish({ ok: false, step: 'failed', message });
        }
        return;
      }

      if (msg.type === 'pairing.rejected') {
        const message = msg.payload.message || 'Pairing request was rejected by the PC owner.';
        notify('rejected', message);
        finish({ ok: false, step: 'rejected', message });
        return;
      }

      if (msg.type === 'pairing.expired') {
        const message = msg.payload.message || 'Pairing session expired. Generate a new QR code.';
        notify('expired', message);
        finish({ ok: false, step: 'expired', message });
        return;
      }

      if (msg.type === 'pairing.cancelled') {
        const message = msg.payload.message || 'Pairing session was cancelled on the PC.';
        notify('cancelled', message);
        finish({ ok: false, step: 'cancelled', message });
        return;
      }

      if (msg.type === 'error') {
        const message = msg.payload.message || 'PC rejected the pairing request.';
        notify('failed', message);
        finish({ ok: false, step: 'failed', message });
      }
    });

    client.connect();
  });

  return {
    promise,
    cancel: () => {
      if (settled) return;
      cancelled = true;
      notify('cancelled', 'Pairing cancelled.');
      finish({ ok: false, step: 'cancelled', message: 'Pairing cancelled.' });
    }
  };
};
