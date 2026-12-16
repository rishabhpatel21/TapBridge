export type NativeTlsWsEvents = {
  onOpen: (event: { connectionId: string }) => void;
  onMessage: (event: { connectionId: string; data: string }) => void;
  onError: (event: { connectionId: string; code: string; message: string }) => void;
  onClose: (event: { connectionId: string; code: number; reason: string }) => void;
};

export type NativeTapBridgeTlsWsModule = {
  connect(connectionId: string, url: string, expectedSpkiPin: string, timeoutMs: number): void;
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
