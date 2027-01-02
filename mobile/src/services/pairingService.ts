import {
  PairingProgressStep,
  PairingQrPayload,
  SavedPcRecord,
  SecureSocketError
} from '../types/pairing';
import { ServerMessage } from '../types/ws';
import { computeCodeProof } from './codePairing';
import { probeServerPin, ProbeFn } from './certificateProbe';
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
  probePin?: ProbeFn;
};

export type PairWithPcOptions = {
  qr: PairingQrPayload;
  /**
   * Pair with a typed code instead of a scanned QR. qr then only supplies the address: its pin,
   * pcId and session fields are learned from the PC and checked as the exchange goes.
   */
  code?: string;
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
  const probePin = deps.probePin ?? probeServerPin;

  let qr = options.qr;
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

  // Fails the pairing when this phone's stable ID cannot be read or saved, so
  // the PC never records a throwaway ID as a new device.
  const loadDeviceFingerprint = async (): Promise<string | null> => {
    try {
      return await credStore.getOrCreateDeviceFingerprint();
    } catch {
      // A cancelled or finished attempt must not report a late failure.
      if (cancelled || settled) return null;
      const message =
        "Could not read this phone's secure storage, so pairing was stopped. Restart the app and try again.";
      notify('failed', message);
      finish({ ok: false, step: 'failed', message });
      return null;
    }
  };

  const promise = new Promise<PairWithPcResult>((resolve) => {
    resolveOuter = resolve;

    notify('validating_pc', `Validating pairing details for ${qr.pcName}...`);

    if (!qr.useTls && !isInsecureDevWsAllowed()) {
      const msg =
        'Unencrypted ws:// pairing is blocked in production builds. Enable wss:// on TapBridge Desktop.';
      notify('failed', msg);
      finish({ ok: false, step: 'failed', errorCode: 'TLS_UNSUPPORTED', message: msg });
      return;
    }

    if (now() >= qr.expiresAt) {
      const msg = 'Pairing code has expired. Generate a new QR code on your PC.';
      notify('expired', msg);
      finish({ ok: false, step: 'expired', message: msg });
      return;
    }

    const open = () => {
      const scheme = qr.useTls ? 'wss' : 'ws';
      const url = formatWebSocketUrl(scheme, qr.ip, qr.port);
      notify(
        'connecting_tls',
        qr.useTls
          ? `Establishing secure TLS connection to ${qr.pcName}...`
          : `Connecting to dev ws:// endpoint (${url})...`
      );
      if (qr.useTls) {
        notify('verifying_certificate', 'Verifying PC certificate against QR SPKI pin...');
      }

      client = createSocket({
        url,
        expectedPin: qr.spkiPin,
        pinFormat: qr.pinFormat,
        timeoutMs: 12_000,
        allowInsecureDevWs: !qr.useTls
      });

      const remainingMs = Math.max(5_000, Math.min(qr.expiresAt - now() + 5_000, 180_000));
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
          qr.useTls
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
          if (qr.useTls && msg.payload.transport !== 'wss') {
            const message = 'Security error: PC refused encrypted TLS transport.';
            notify('failed', message);
            finish({ ok: false, step: 'failed', errorCode: 'TLS_UNSUPPORTED', message });
            return;
          }
          if ((qr.pcId && msg.payload.pcId !== qr.pcId) || msg.payload.spkiPin !== qr.spkiPin) {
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

          if (!qr.pcId) {
            qr = { ...qr, pcId: msg.payload.pcId, pcName: msg.payload.pcName || qr.pcName };
          }
          if (options.code && !pairingRequestSent) {
            pairingRequestSent = true;
            if (!client?.send(JSON.stringify({ type: 'pairing.code_start' }))) {
              const errMsg = 'Failed to send pairing request over secure socket.';
              notify('failed', errMsg);
              finish({ ok: false, step: 'failed', message: errMsg });
            }
            return;
          }
          if (!pairingRequestSent) {
            pairingRequestSent = true;
            notify('requesting_approval', `Sending pairing request to ${qr.pcName}...`);
            const deviceFingerprint = await loadDeviceFingerprint();
            if (!deviceFingerprint) return;
            if (cancelled || settled || !client) return;
            const sent = client.send(
              JSON.stringify({
                type: 'pairing.request',
                payload: {
                  protocolVersion: 3,
                  sessionId: qr.sessionId,
                  challenge: qr.challenge,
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

        if (msg.type === 'pairing.code_params') {
          if (!options.code || !qr.pcId || qr.sessionId) return;
          qr = { ...qr, sessionId: msg.payload.sessionId };
          notify('requesting_approval', `Sending pairing request to ${qr.pcName}...`);
          const deviceFingerprint = await loadDeviceFingerprint();
          if (!deviceFingerprint) return;
          if (cancelled || settled || !client) return;
          const proof = computeCodeProof({
            code: options.code,
            saltHex: msg.payload.salt,
            iterations: msg.payload.iterations,
            spkiPin: qr.spkiPin,
            sessionId: msg.payload.sessionId,
            deviceFingerprint
          });
          if (!proof) {
            const errMsg = 'The PC sent pairing details this app does not accept.';
            notify('failed', errMsg);
            finish({ ok: false, step: 'failed', message: errMsg });
            return;
          }
          const sent = client.send(
            JSON.stringify({
              type: 'pairing.code_request',
              payload: {
                protocolVersion: 3,
                sessionId: msg.payload.sessionId,
                proof,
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
          return;
        }

        if (msg.type === 'pairing.status') {
          if (msg.payload.sessionId !== qr.sessionId) return;
          notify(
            'waiting_approval',
            msg.payload.message ?? `Waiting for approval on ${qr.pcName}...`
          );
          return;
        }

        if (msg.type === 'pairing.complete') {
          if (
            msg.payload.sessionId !== qr.sessionId ||
            msg.payload.pcId !== qr.pcId ||
            msg.payload.spkiPin !== qr.spkiPin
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

          notify(
            'saving_credentials',
            'Saving device credential & trusted pin in OS SecureStore...'
          );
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
              pcName: msg.payload.pcName || qr.pcName,
              ip: qr.ip,
              port: qr.port,
              useTls: qr.useTls,
              pinFormat: 'spki-sha256',
              spkiPin: msg.payload.spkiPin,
              certFingerprint: msg.payload.certFingerprint.trim().toUpperCase(),
              deviceId: msg.payload.deviceId,
              pairedAt: verifiedAt,
              lastConnectedAt: null,
              lastVerifiedAt: qr.useTls ? verifiedAt : null,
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
    };

    if (!options.code) {
      open();
      return;
    }
    notify('verifying_certificate', `Looking for ${qr.pcName} on your network...`);
    void probePin(qr.ip, qr.port, 8_000).then((probe) => {
      if (cancelled || settled) return;
      if (!probe.ok) {
        notify('failed', probe.message);
        finish({
          ok: false,
          step: 'failed',
          errorCode: 'TLS_HANDSHAKE_FAILED',
          message: probe.message
        });
        return;
      }
      qr = { ...qr, spkiPin: probe.spkiPin };
      open();
    });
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
