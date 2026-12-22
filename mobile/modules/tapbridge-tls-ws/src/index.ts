export type NativeTlsWsEvents = {
  onOpen: (event: { connectionId: string }) => void;
  onMessage: (event: { connectionId: string; data: string }) => void;
  onError: (event: { connectionId: string; code: string; message: string }) => void;
  onClose: (event: { connectionId: string; code: number; reason: string }) => void;
  /** Result of probeCertificate. Exactly one of spkiPin or errorCode is set. */
  onCertificateProbe: (event: {
    probeId: string;
    spkiPin?: string;
    errorCode?: string;
    message?: string;
  }) => void;
};

export type NativeTapBridgeTlsWsModule = {
  connect(connectionId: string, url: string, expectedSpkiPin: string, timeoutMs: number): void;
  /**
   * Opens a TLS handshake only to read the server's SPKI SHA-256 pin, then closes it without
   * sending any data. Used by pairing with a code. Never use the result to skip pinning: the
   * pairing connection that follows is pinned to it, and the code proof is bound to it.
   */
  probeCertificate(probeId: string, host: string, port: number, timeoutMs: number): void;
  send(connectionId: string, message: string): boolean;
  close(connectionId: string, code: number, reason: string): void;
  addListener<K extends keyof NativeTlsWsEvents>(
    eventName: K,
    listener: NativeTlsWsEvents[K]
  ): { remove: () => void };
};

const getExpoRuntime = (): {
  isRunningInExpoGo?: () => boolean;
  requireOptionalNativeModule?: <T = unknown>(moduleName: string) => T | null;
} | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo');
  } catch {
    return null;
  }
};

export const isExpoGoRuntime = (): boolean => {
  try {
    const expo = getExpoRuntime();
    return Boolean(expo?.isRunningInExpoGo?.());
  } catch {
    return false;
  }
};

export const getNativeTlsWsModule = (): NativeTapBridgeTlsWsModule | null => {
  if (isExpoGoRuntime()) {
    return null;
  }
  try {
    const expo = getExpoRuntime();
    return (
      expo?.requireOptionalNativeModule?.<NativeTapBridgeTlsWsModule>('TapBridgeTlsWs') ?? null
    );
  } catch {
    return null;
  }
};
