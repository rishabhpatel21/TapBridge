import { useCallback, useEffect, useRef, useState } from 'react';
import { StatusVariant } from '../components/StatusPill';
import { hmacSha256Hex } from '../services/cryptoHmac';
import { secureCredentialStore } from '../services/secureCredentialStore';
import { SavedPcRecord } from '../types/pairing';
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
  }) => void;
  onRevoked?: (message: string) => void;
};

const normalizeFp = (fp: string): string => fp.trim().toUpperCase();

export const useWebSocketClient = ({
  targetPc,
  autoConnect,
  onMessage,
  onAuthenticated,
  onRevoked
}: Options) => {
  const [status, setStatus] = useState<StatusVariant>('disconnected');
  const [connectionPhase, setConnectionPhase] = useState<ConnectionPhase>('disconnected');
  const [error, setError] = useState<string | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const authTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reconnectAttemptRef = useRef(0);
  const shouldReconnectRef = useRef(false);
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

  const closeActiveSocket = useCallback((reason = 'client_close') => {
    authenticatedRef.current = false;
    if (authTimerRef.current) {
      clearTimeout(authTimerRef.current);
      authTimerRef.current = null;
    }
    if (pingTimerRef.current) {
      clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    const ws = socketRef.current;
    socketRef.current = null;
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        ws.close(1000, reason);
      } catch {
        // ignore close failures
      }
    }
  }, []);

  const disconnect = useCallback(() => {
    connectionGenRef.current += 1;
    shouldReconnectRef.current = false;
    reconnectAttemptRef.current = 0;
    clearTimers();
    closeActiveSocket('manual_disconnect');
    setStatus('disconnected');
    setConnectionPhase('disconnected');
    setError(null);
  }, [clearTimers, closeActiveSocket]);

  const openConnection = useCallback(
    async (pcOverride?: SavedPcRecord) => {
      const pc = pcOverride ?? targetPcRef.current;
      if (!pc) {
        setStatus('disconnected');
        setConnectionPhase('disconnected');
        setError('No paired PC selected.');
        return;
      }

      const gen = ++connectionGenRef.current;
      clearTimers();
      closeActiveSocket('reconnect_reset');
      shouldReconnectRef.current = true;
      setError(null);
      setStatus('connecting');
      setConnectionPhase('connecting');

      const credResult = await secureCredentialStore.getPcCredential(pc.pcId);
      if (gen !== connectionGenRef.current) return;

      if (!credResult.ok) {
        shouldReconnectRef.current = false;
        const msg =
          credResult.reason === 'corrupted'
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
      const expectedFingerprint = normalizeFp(pc.certFingerprint);
      if (normalizeFp(storedSecrets.certFingerprint) !== expectedFingerprint) {
        shouldReconnectRef.current = false;
        setStatus('error');
        setConnectionPhase('security_error');
        setError('Stored certificate fingerprint mismatch. Pair this device again.');
        return;
      }

      const scheme = pc.useTls ? 'wss' : 'ws';
      const url = `${scheme}://${pc.ip}:${pc.port}`;

      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch (err) {
        setStatus('error');
        setConnectionPhase('error');
        setError(err instanceof Error ? err.message : 'Unable to initialize WebSocket');
        return;
      }

      socketRef.current = ws;

      const scheduleReconnect = () => {
        if (!shouldReconnectRef.current || gen !== connectionGenRef.current) return;
        const attempt = reconnectAttemptRef.current;
        const delay = Math.min(1000 * Math.pow(2, attempt), 8000);
        reconnectAttemptRef.current = attempt + 1;
        setStatus('connecting');
        setConnectionPhase('reconnecting');
        reconnectTimerRef.current = setTimeout(() => {
          if (shouldReconnectRef.current && gen === connectionGenRef.current) {
            void openConnection(pc);
          }
        }, delay);
      };

      ws.onopen = () => {
        if (gen !== connectionGenRef.current) return;
        setStatus('connecting');
        setConnectionPhase('verifying_identity');
        authTimerRef.current = setTimeout(() => {
          if (!authenticatedRef.current && gen === connectionGenRef.current) {
            setError('Authentication timed out waiting for PC challenge.');
            closeActiveSocket('auth_timeout');
            scheduleReconnect();
          }
        }, 15_000);
      };

      ws.onerror = () => {
        if (gen !== connectionGenRef.current) return;
        setStatus('error');
        setConnectionPhase('error');
        setError(
          pc.useTls
            ? 'Secure WebSocket connection failed. Verify the PC is online and its TLS certificate is trusted.'
            : 'WebSocket connection failed. Verify PC address and Wi-Fi.'
        );
      };

      ws.onclose = () => {
        if (gen !== connectionGenRef.current) return;
        if (pingTimerRef.current) {
          clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (authTimerRef.current) {
          clearTimeout(authTimerRef.current);
          authTimerRef.current = null;
        }
        socketRef.current = null;
        authenticatedRef.current = false;
        if (shouldReconnectRef.current) {
          scheduleReconnect();
        } else if (
          connectionPhase !== 'revoked' &&
          connectionPhase !== 'security_error'
        ) {
          setStatus('disconnected');
        }
      };

      ws.onmessage = (event) => {
        if (gen !== connectionGenRef.current || typeof event.data !== 'string') return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'connection.status') {
          if (pc.useTls && msg.payload.transport !== 'wss') {
            shouldReconnectRef.current = false;
            setStatus('error');
            setConnectionPhase('security_error');
            setError('Security violation: PC refused TLS transport.');
            closeActiveSocket('tls_downgrade_blocked');
            return;
          }
          if (
            msg.payload.pcId !== pc.pcId ||
            normalizeFp(msg.payload.certFingerprint) !== expectedFingerprint
          ) {
            shouldReconnectRef.current = false;
            setStatus('error');
            setConnectionPhase('security_error');
            setError(
              'Security error: PC certificate fingerprint changed or does not match paired PC.'
            );
            closeActiveSocket('fingerprint_mismatch');
            return;
          }
          return;
        }

        if (msg.type === 'auth.challenge') {
          if (
            msg.payload.pcId !== pc.pcId ||
            normalizeFp(msg.payload.certFingerprint) !== expectedFingerprint
          ) {
            shouldReconnectRef.current = false;
            setStatus('error');
            setConnectionPhase('security_error');
            setError('Security error: auth challenge PC identity mismatch.');
            closeActiveSocket('challenge_identity_mismatch');
            return;
          }
          setStatus('connecting');
          setConnectionPhase('authenticating');
          const proof = hmacSha256Hex(
            storedSecrets.credential,
            `${msg.payload.nonce}|${storedSecrets.deviceId}|${expectedFingerprint}`
          );
          try {
            ws.send(
              JSON.stringify({
                type: 'auth.response',
                payload: {
                  deviceId: storedSecrets.deviceId,
                  nonce: msg.payload.nonce,
                  proof
                }
              })
            );
          } catch {
            // socket close will trigger retry
          }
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

          pingTimerRef.current = setInterval(() => {
            if (ws.readyState === WebSocket.OPEN && authenticatedRef.current) {
              try {
                ws.send(JSON.stringify({ type: 'ping' }));
              } catch {
                // ignore
              }
            }
          }, 10_000);

          onAuthenticatedRef.current?.({
            pcId: msg.payload.pcId,
            pcName: msg.payload.pcName,
            deviceId: msg.payload.deviceId,
            credentialVersion: msg.payload.credentialVersion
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
          closeActiveSocket(msg.payload.code);
          if (isRevoked) {
            onRevokedRef.current?.(msg.payload.message);
          }
          return;
        }

        onMessageRef.current?.(msg);
      };
    },
    [clearTimers, closeActiveSocket, connectionPhase]
  );

  const connect = useCallback(
    (pcOverride?: SavedPcRecord) => {
      reconnectAttemptRef.current = 0;
      void openConnection(pcOverride);
    },
    [openConnection]
  );

  const send = useCallback((message: ClientMessage) => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !authenticatedRef.current) {
      return false;
    }
    try {
      ws.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    if (autoConnect && targetPc) {
      void openConnection(targetPc);
    } else if (!targetPc) {
      disconnect();
    }
    return () => {
      connectionGenRef.current += 1;
      shouldReconnectRef.current = false;
      clearTimers();
      closeActiveSocket('unmount');
    };
    // Intentionally track targetPc?.pcId + autoConnect so metadata updates don't flap socket
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoConnect, targetPc?.pcId]);

  return {
    status,
    connectionPhase,
    error,
    connect,
    disconnect,
    send
  };
};
