import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { StatusVariant } from '../components/StatusPill';
import { hmacSha256Hex } from '../services/cryptoHmac';
import { isInsecureDevWsAllowed, isValidSpkiPin } from '../services/qrParser';
import { nextReconnectDelayMs, shouldResumeOnForeground } from '../services/reconnectPolicy';
import { secureCredentialStore } from '../services/secureCredentialStore';
import {
  createSecureWebSocketClient,
  formatWebSocketUrl,
  mapSecureSocketErrorMessage,
  SecureWebSocketClient
} from '../services/secureWebSocket';
import { SavedPcRecord, SecureSocketErrorCode } from '../types/pairing';
import { ClientMessage, ServerMessage } from '../types/ws';

export type ConnectionPhase =
  | 'disconnected'
  | 'connecting'
  | 'verifying_identity'
  | 'authenticating'
  | 'authenticated'
  | 'reconnecting'
  | 'revoked'
  | 'security_error'
  | 'error';

type Options = {
  targetPc: SavedPcRecord | null;
  autoConnect: boolean;
  onMessage?: (message: ServerMessage) => void;
  onAuthenticated?: (info: {
    pcId: string;
    pcName: string;
    deviceId: string;
    credentialVersion: number;
    verifiedTls: boolean;
  }) => void;
  onRevoked?: (message: string) => void;
};

const NON_RETRYABLE_TLS_ERRORS = new Set<SecureSocketErrorCode>([
  'CERTIFICATE_PIN_MISMATCH',
  'CERTIFICATE_EXPIRED',
  'CERTIFICATE_INVALID',
  'HOSTNAME_MISMATCH',
  'TLS_UNSUPPORTED'
]);

export const useWebSocketClient = ({
  targetPc,
  autoConnect,
  onMessage,
  onAuthenticated,
  onRevoked
}: Options) => {
  const [status, setStatus] = useState<StatusVariant>('disconnected');
  const [connectionPhase, setConnectionPhaseState] = useState<ConnectionPhase>('disconnected');
  const phaseRef = useRef<ConnectionPhase>('disconnected');
  const setConnectionPhase = useCallback((next: ConnectionPhase) => {
    phaseRef.current = next;
    setConnectionPhaseState(next);
  }, []);

  const [error, setError] = useState<string | null>(null);
  const [tlsErrorCode, setTlsErrorCode] = useState<SecureSocketErrorCode | null>(null);

  const clientRef = useRef<SecureWebSocketClient | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const authTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reconnectAttemptRef = useRef(0);
  const shouldReconnectRef = useRef(false);
  /** Automatic retries ran out. Reopening the app may try again; nothing else does. */
  const gaveUpRef = useRef(false);
  const authenticatedRef = useRef(false);
  const connectionGenRef = useRef(0);

  const targetPcRef = useRef<SavedPcRecord | null>(targetPc);
  const onMessageRef = useRef(onMessage);
  const onAuthenticatedRef = useRef(onAuthenticated);
  const onRevokedRef = useRef(onRevoked);

  useEffect(() => {
    targetPcRef.current = targetPc;
  }, [targetPc]);

  useEffect(() => {
    onMessageRef.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    onAuthenticatedRef.current = onAuthenticated;
  }, [onAuthenticated]);

  useEffect(() => {
    onRevokedRef.current = onRevoked;
  }, [onRevoked]);

  const clearTimers = useCallback(() => {
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pingTimerRef.current) {
      clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (authTimerRef.current) {
      clearTimeout(authTimerRef.current);
      authTimerRef.current = null;
    }
  }, []);

  const closeActiveClient = useCallback((reason = 'client_close') => {
    authenticatedRef.current = false;
    if (authTimerRef.current) {
      clearTimeout(authTimerRef.current);
      authTimerRef.current = null;
    }
    if (pingTimerRef.current) {
      clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    const client = clientRef.current;
    clientRef.current = null;
    if (client) {
      client.onOpen(() => {});
      client.onMessage(() => {});
      client.onError(() => {});
      client.onClose(() => {});
      try {
        client.close(1000, reason);
      } catch {
        // ignore close failures
      }
    }
  }, []);

  const disconnect = useCallback(() => {
    connectionGenRef.current += 1;
    shouldReconnectRef.current = false;
    gaveUpRef.current = false;
    reconnectAttemptRef.current = 0;
    clearTimers();
    closeActiveClient('manual_disconnect');
    setStatus('disconnected');
    setConnectionPhase('disconnected');
    setError(null);
    setTlsErrorCode(null);
  }, [clearTimers, closeActiveClient, setConnectionPhase]);

  const openConnection = useCallback(
    async (pcOverride?: SavedPcRecord) => {
      const pc = pcOverride ?? targetPcRef.current;
      if (!pc) {
        setStatus('disconnected');
        setConnectionPhase('disconnected');
        setError('No paired PC selected.');
        setTlsErrorCode(null);
        return;
      }

      const gen = ++connectionGenRef.current;
      clearTimers();
      closeActiveClient('reconnect_reset');
      shouldReconnectRef.current = true;
      gaveUpRef.current = false;
      setError(null);
      setTlsErrorCode(null);

      if (!pc.useTls && !isInsecureDevWsAllowed()) {
        shouldReconnectRef.current = false;
        setStatus('error');
        setConnectionPhase('security_error');
        setTlsErrorCode('TLS_UNSUPPORTED');
        setError('Plaintext ws:// connections are disabled. Re-pair with TLS (wss://).');
        return;
      }

      if (!isValidSpkiPin(pc.spkiPin) || pc.pinFormat !== 'spki-sha256') {
        shouldReconnectRef.current = false;
        setStatus('error');
        setConnectionPhase('security_error');
        setTlsErrorCode('CERTIFICATE_INVALID');
        setError(
          !pc.spkiPin
            ? 'This saved PC uses legacy v2 pairing without a native SPKI pin. Re-pair with a v3 QR code.'
            : 'Saved SPKI pin format is invalid. Re-pair with a v3 QR code.'
        );
        return;
      }

      setStatus('connecting');
      setConnectionPhase('verifying_identity');

      const credResult = await secureCredentialStore.getPcCredential(pc.pcId);
      if (gen !== connectionGenRef.current) return;

      if (!credResult.ok) {
        shouldReconnectRef.current = false;
        const msg =
          credResult.reason === 'legacy_unpinned'
            ? 'Stored credential requires upgrade to v3 native SPKI pinning. Re-pair this device.'
            : credResult.reason === 'corrupted'
              ? 'Stored device credential is corrupted. Pair this device again.'
              : credResult.reason === 'unavailable'
                ? 'OS SecureStore is unavailable. Pair this device again.'
                : 'No credential found for this PC. Pair this device first.';
        setStatus('error');
        setConnectionPhase('security_error');
        setError(msg);
        return;
      }

      const storedSecrets = credResult.secrets;
      if (
        !isValidSpkiPin(storedSecrets.spkiPin) ||
        storedSecrets.spkiPin !== pc.spkiPin ||
        storedSecrets.pinFormat !== 'spki-sha256'
      ) {
        shouldReconnectRef.current = false;
        setStatus('error');
        setConnectionPhase('security_error');
        setTlsErrorCode('CERTIFICATE_PIN_MISMATCH');
        setError('PC security identity has changed. Connection blocked.');
        return;
      }

      const scheme = pc.useTls ? 'wss' : 'ws';
      const url = formatWebSocketUrl(scheme, pc.ip, pc.port);

      const client = createSecureWebSocketClient({
        url,
        expectedPin: storedSecrets.spkiPin,
        pinFormat: 'spki-sha256',
        timeoutMs: 12_000,
        allowInsecureDevWs: !pc.useTls
      });
      clientRef.current = client;

      const scheduleReconnect = () => {
        if (!shouldReconnectRef.current || gen !== connectionGenRef.current) return;
        const attempt = reconnectAttemptRef.current;
        const delay = nextReconnectDelayMs(attempt);
        if (delay === null) {
          shouldReconnectRef.current = false;
          gaveUpRef.current = true;
          setStatus('error');
          setConnectionPhase('error');
          setError(
            `Could not reach ${pc.pcName}. Check that the PC is awake, TapBridge is open on it, and both devices are on the same Wi-Fi.`
          );
          return;
        }
        reconnectAttemptRef.current = attempt + 1;
        setStatus('connecting');
        setConnectionPhase('reconnecting');
        reconnectTimerRef.current = setTimeout(() => {
          if (shouldReconnectRef.current && gen === connectionGenRef.current) {
            void openConnection(pc);
          }
        }, delay);
      };

      let tlsOpenConfirmed = false;

      client.onOpen(() => {
        if (gen !== connectionGenRef.current) return;
        tlsOpenConfirmed = true;
        setStatus('connecting');
        setConnectionPhase('authenticating');
        authTimerRef.current = setTimeout(() => {
          if (!authenticatedRef.current && gen === connectionGenRef.current) {
            setError('Authentication timed out waiting for PC challenge.');
            closeActiveClient('auth_timeout');
            scheduleReconnect();
          }
        }, 15_000);
      });

      client.onError((sockErr) => {
        if (gen !== connectionGenRef.current) return;
        authenticatedRef.current = false;
        setTlsErrorCode(sockErr.code);
        const message = mapSecureSocketErrorMessage(sockErr);
        setError(message);

        if (NON_RETRYABLE_TLS_ERRORS.has(sockErr.code)) {
          shouldReconnectRef.current = false;
          setStatus('error');
          setConnectionPhase('security_error');
          closeActiveClient(sockErr.code);
          return;
        }

        setStatus('error');
        setConnectionPhase('error');
      });

      client.onClose(() => {
        if (gen !== connectionGenRef.current) return;
        if (pingTimerRef.current) {
          clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (authTimerRef.current) {
          clearTimeout(authTimerRef.current);
          authTimerRef.current = null;
        }
        clientRef.current = null;
        authenticatedRef.current = false;
        if (shouldReconnectRef.current) {
          scheduleReconnect();
        } else if (phaseRef.current !== 'revoked' && phaseRef.current !== 'security_error') {
          setStatus('disconnected');
        }
      });

      client.onMessage((raw) => {
        if (gen !== connectionGenRef.current || !tlsOpenConfirmed) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(raw) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'connection.status') {
          if (pc.useTls && msg.payload.transport !== 'wss') {
            shouldReconnectRef.current = false;
            setStatus('error');
            setConnectionPhase('security_error');
            setTlsErrorCode('TLS_UNSUPPORTED');
            setError('Security violation: PC refused TLS transport.');
            closeActiveClient('tls_downgrade_blocked');
            return;
          }
          if (msg.payload.pcId !== pc.pcId || msg.payload.spkiPin !== storedSecrets.spkiPin) {
            shouldReconnectRef.current = false;
            setStatus('error');
            setConnectionPhase('security_error');
            setTlsErrorCode('CERTIFICATE_PIN_MISMATCH');
            setError('PC security identity has changed. Connection blocked.');
            closeActiveClient('pin_mismatch');
            return;
          }
          return;
        }

        if (msg.type === 'auth.challenge') {
          if (msg.payload.pcId !== pc.pcId || msg.payload.spkiPin !== storedSecrets.spkiPin) {
            shouldReconnectRef.current = false;
            setStatus('error');
            setConnectionPhase('security_error');
            setTlsErrorCode('CERTIFICATE_PIN_MISMATCH');
            setError('PC security identity has changed. Connection blocked.');
            closeActiveClient('challenge_pin_mismatch');
            return;
          }
          setStatus('connecting');
          setConnectionPhase('authenticating');
          const proof = hmacSha256Hex(
            storedSecrets.credential,
            `${msg.payload.nonce}|${storedSecrets.deviceId}|${storedSecrets.spkiPin}`
          );
          client.send(
            JSON.stringify({
              type: 'auth.response',
              payload: {
                deviceId: storedSecrets.deviceId,
                nonce: msg.payload.nonce,
                proof
              }
            })
          );
          return;
        }

        if (msg.type === 'auth.success') {
          if (authTimerRef.current) {
            clearTimeout(authTimerRef.current);
            authTimerRef.current = null;
          }
          authenticatedRef.current = true;
          reconnectAttemptRef.current = 0;
          setStatus('connected');
          setConnectionPhase('authenticated');
          setError(null);
          setTlsErrorCode(null);

          pingTimerRef.current = setInterval(() => {
            if (client.isConnected() && authenticatedRef.current) {
              client.send(JSON.stringify({ type: 'ping' }));
            }
          }, 10_000);

          onAuthenticatedRef.current?.({
            pcId: msg.payload.pcId,
            pcName: msg.payload.pcName,
            deviceId: msg.payload.deviceId,
            credentialVersion: msg.payload.credentialVersion,
            verifiedTls: pc.useTls
          });
          return;
        }

        if (msg.type === 'auth.failed') {
          authenticatedRef.current = false;
          shouldReconnectRef.current = false;
          const isRevoked = msg.payload.code === 'revoked';
          setStatus('error');
          setConnectionPhase(isRevoked ? 'revoked' : 'security_error');
          setError(msg.payload.message);
          closeActiveClient(msg.payload.code);
          if (isRevoked) {
            onRevokedRef.current?.(msg.payload.message);
          }
          return;
        }

        onMessageRef.current?.(msg);
      });

      client.connect();
    },
    [clearTimers, closeActiveClient, setConnectionPhase]
  );

  const connect = useCallback(
    (pcOverride?: SavedPcRecord) => {
      reconnectAttemptRef.current = 0;
      void openConnection(pcOverride);
    },
    [openConnection]
  );

  const send = useCallback((message: ClientMessage) => {
    const client = clientRef.current;
    if (!client || !client.isConnected() || !authenticatedRef.current) {
      return false;
    }
    return client.send(JSON.stringify(message));
  }, []);

  useEffect(() => {
    let previousAppState: string = AppState.currentState ?? 'active';
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      const resume = shouldResumeOnForeground({
        appState: nextAppState,
        previousAppState,
        wantsConnection: shouldReconnectRef.current || gaveUpRef.current,
        authenticated: authenticatedRef.current
      });
      previousAppState = nextAppState;
      const pc = targetPcRef.current;
      if (!resume || !pc) return;
      // The OS may have suspended the socket; skip any pending backoff and retry now.
      reconnectAttemptRef.current = 0;
      void openConnection(pc);
    });
    return () => subscription.remove();
  }, [openConnection]);

  useEffect(() => {
    if (autoConnect && targetPc) {
      reconnectAttemptRef.current = 0;
      void openConnection(targetPc);
    } else if (!targetPc) {
      disconnect();
    }
    return () => {
      connectionGenRef.current += 1;
      shouldReconnectRef.current = false;
      gaveUpRef.current = false;
      clearTimers();
      closeActiveClient('unmount');
    };
    // Intentionally track targetPc?.pcId + autoConnect so metadata updates don't flap socket
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoConnect, targetPc?.pcId]);

  return {
    status,
    connectionPhase,
    error,
    tlsErrorCode,
    connect,
    disconnect,
    send
  };
};
