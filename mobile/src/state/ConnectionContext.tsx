import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { Alert, Platform } from 'react-native';
import { StatusVariant } from '../components/StatusPill';
import { ConnectionPhase, useWebSocketClient } from '../hooks/useWebSocketClient';
import { PairingHandle, startPairingWithPc } from '../services/pairingService';
import {
  LegacyMigrationResult,
  findSupersededPcs,
  removeSupersededPcs,
  savedPcsStore
} from '../services/savedPcsStore';
import { getPinningRuntimeSupport } from '../services/secureWebSocket';
import {
  LaunchOutcome,
  PairingProgressStep,
  PairingQrPayload,
  SavedPcRecord,
  SecureSocketErrorCode
} from '../types/pairing';
import { AppEntry, ClientMessage, MediaCommand, ServerMessage } from '../types/ws';
import {
  ControlsState,
  INITIAL_CONTROLS_STATE,
  dropObsState,
  dropRunningState,
  reduceControlsMessage
} from '../services/controlsState';
import { type ObsAction, errorEndsAppsLoading } from '../services/obsState';
import {
  INITIAL_OBS_ASKS,
  type ObsAskTracker,
  decideObsAsk,
  hasWaitedOutObsAsk,
  resetObsAsks
} from '../services/obsPanel';
import type { SystemAction } from '../services/systemActions';

type ConnectionContextValue = {
  ip: string;
  port: number;
  status: StatusVariant;
  connectionPhase: ConnectionPhase;
  error: string | null;
  tlsErrorCode: SecureSocketErrorCode | null;
  pinningSupport: { supported: boolean; isExpoGo: boolean; reason?: string };
  lastLaunchStatus: { outcome: LaunchOutcome; message?: string; requestId?: string } | null;
  savedPcs: SavedPcRecord[];
  activePc: SavedPcRecord | null;
  legacyMigration: LegacyMigrationResult;
  isRevoked: boolean;
  pairingStep: PairingProgressStep;
  pairingMessage: string | null;
  pairingTargetName: string | null;
  connect: () => void;
  connectToPc: (pcId: string) => Promise<void>;
  disconnect: () => void;
  pairNewPc: (qr: PairingQrPayload, code?: string) => Promise<SavedPcRecord | null>;
  cancelPairing: () => void;
  dismissPairing: () => void;
  /** Resolves true when the PC was removed, false when the saved list could not be changed. */
  forgetPc: (pcId: string) => Promise<boolean>;
  renamePc: (pcId: string, pcName: string) => Promise<void>;
  dismissLegacyNotice: () => void;
  send: (message: ClientMessage) => boolean;
  controls: ControlsState;
  requestControls: () => void;
  sendSystemAction: (action: SystemAction) => boolean;
  setVolumeLevel: (level: number) => boolean;
  requestMediaPlayers: () => boolean;
  /** Ask the PC to push music changes; call only when `controls.mediaPush` is true. */
  subscribeMedia: () => boolean;
  unsubscribeMedia: () => boolean;
  controlMediaPlayer: (playerId: string, command: MediaCommand) => boolean;
  seekMediaPlayer: (playerId: string, positionSec: number) => boolean;
  /** 'poll' refreshes an answered state and is never held back. */
  requestObsState: (options?: { retry?: boolean; poll?: boolean }) => 'sent' | 'held' | 'failed';
  /** True once an ask on this connection has waited its full time with no answer. */
  obsAsksWaitedOut: () => boolean;
  sendObsAction: (action: ObsAction, target?: string) => boolean;
  /** Sets an OBS input's level in dB. Only send it when the PC reported `volumeDb`. */
  sendObsVolume: (input: string, db: number) => boolean;
  apps: AppEntry[];
  appsLoading: boolean;
  iconsLoading: boolean;
  iconsTotal: number;
  appsError: string | undefined;
  runningIds: string[];
  requestApps: (
    optionsOrRefresh?: boolean | { refresh?: boolean; includeIcons?: boolean },
    includeIcons?: boolean
  ) => void;
};

const ConnectionContext = createContext<ConnectionContextValue | null>(null);

const resolveDeviceInfo = (): {
  deviceName: string;
  devicePlatform: 'android' | 'ios' | 'unknown';
} => {
  const platform: 'android' | 'ios' | 'unknown' =
    Platform.OS === 'android' || Platform.OS === 'ios' ? Platform.OS : 'unknown';
  let deviceName =
    platform === 'ios' ? 'iPhone' : platform === 'android' ? 'Android Device' : 'Mobile Device';
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Device = require('expo-device') as {
      deviceName?: string | null;
      modelName?: string | null;
    };
    const candidate = (Device.deviceName || Device.modelName || '').trim();
    if (candidate) {
      deviceName = candidate.slice(0, 64);
    }
  } catch {
    // ignore unavailable expo-device in test environments
  }
  return { deviceName, devicePlatform: platform };
};

export const ConnectionProvider = ({ children }: { children: React.ReactNode }) => {
  const [savedPcs, setSavedPcs] = useState<SavedPcRecord[]>([]);
  const [activePcId, setActivePcId] = useState<string | null>(null);
  const [legacyMigration, setLegacyMigration] = useState<LegacyMigrationResult>({
    migrated: false
  });
  const [isRevoked, setIsRevoked] = useState(false);
  const [lastLaunchStatus, setLastLaunchStatus] = useState<{
    outcome: LaunchOutcome;
    message?: string;
    requestId?: string;
  } | null>(null);

  const [apps, setApps] = useState<AppEntry[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [runningIds, setRunningIds] = useState<string[]>([]);
  const [iconsLoading, setIconsLoading] = useState(false);
  const [iconsTotal, setIconsTotal] = useState(0);
  const [appsError, setAppsError] = useState<string | undefined>(undefined);

  const [controls, setControls] = useState<ControlsState>(INITIAL_CONTROLS_STATE);

  const [pairingStep, setPairingStep] = useState<PairingProgressStep>('idle');
  const [pairingMessage, setPairingMessage] = useState<string | null>(null);
  const [pairingTargetName, setPairingTargetName] = useState<string | null>(null);

  const pairingHandleRef = useRef<PairingHandle | null>(null);
  const iconCacheRef = useRef<Map<string, string>>(new Map());
  const appsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iconsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const activePc = useMemo(
    () => savedPcs.find((item) => item.pcId === activePcId) ?? null,
    [savedPcs, activePcId]
  );

  const clearAppsTimeouts = useCallback(() => {
    if (appsTimeoutRef.current) {
      clearTimeout(appsTimeoutRef.current);
      appsTimeoutRef.current = null;
    }
    if (iconsTimeoutRef.current) {
      clearTimeout(iconsTimeoutRef.current);
      iconsTimeoutRef.current = null;
    }
  }, []);

  const resetAppsState = useCallback(() => {
    clearAppsTimeouts();
    iconCacheRef.current = new Map();
    setApps([]);
    setRunningIds([]);
    setAppsLoading(false);
    setIconsLoading(false);
    setIconsTotal(0);
    setAppsError(undefined);
    setLastLaunchStatus(null);
    setControls(INITIAL_CONTROLS_STATE);
  }, [clearAppsTimeouts]);

  useEffect(() => {
    const hydrate = async () => {
      const migration = await savedPcsStore.migrateLegacyConnectionStorage();
      setLegacyMigration(migration);
      const [pcs, savedActiveId] = await Promise.all([
        savedPcsStore.loadSavedPcs(),
        savedPcsStore.getActivePcId()
      ]);
      setSavedPcs(pcs);
      if (savedActiveId && pcs.some((p) => p.pcId === savedActiveId)) {
        setActivePcId(savedActiveId);
      } else if (pcs.length > 0) {
        setActivePcId(pcs[0].pcId);
      } else {
        setActivePcId(null);
      }
      setHydrated(true);
    };
    void hydrate();
  }, []);

  const handleServerMessage = useCallback(
    (msg: ServerMessage) => {
      setControls((prev) => reduceControlsMessage(prev, msg));

      if (msg.type === 'apps') {
        if (appsTimeoutRef.current) {
          clearTimeout(appsTimeoutRef.current);
          appsTimeoutRef.current = null;
        }
        setAppsLoading(false);
        setAppsError(undefined);
        const merged = msg.payload.apps.map((entry) => {
          const cached = iconCacheRef.current.get(entry.id);
          if (entry.icon?.dataUri) {
            iconCacheRef.current.set(entry.id, entry.icon.dataUri);
            return entry;
          }
          if (cached) {
            return { ...entry, icon: { dataUri: cached } };
          }
          return entry;
        });
        setApps(merged);
        const totalIcons = msg.payload.iconsTotal ?? 0;
        setIconsTotal(totalIcons);
        setIconsLoading(totalIcons > 0);
        if (totalIcons > 0) {
          if (iconsTimeoutRef.current) clearTimeout(iconsTimeoutRef.current);
          iconsTimeoutRef.current = setTimeout(() => {
            setIconsLoading(false);
          }, 15_000);
        }
        return;
      }

      if (msg.type === 'app_icons') {
        const updates = new Map<string, string>();
        msg.payload.icons.forEach((icon) => {
          iconCacheRef.current.set(icon.id, icon.dataUri);
          updates.set(icon.id, icon.dataUri);
        });
        setApps((prev) =>
          prev.map((app) => {
            const dataUri = updates.get(app.id);
            return dataUri ? { ...app, icon: { dataUri } } : app;
          })
        );
        return;
      }

      if (msg.type === 'app_icons_done') {
        if (iconsTimeoutRef.current) {
          clearTimeout(iconsTimeoutRef.current);
          iconsTimeoutRef.current = null;
        }
        setIconsLoading(false);
        return;
      }

      if (msg.type === 'running') {
        setRunningIds(msg.payload.ids);
        return;
      }

      if (msg.type === 'apps_changed') {
        setApps((prev) => prev);
        return;
      }

      if (msg.type === 'status') {
        if (msg.payload.launchStatus) {
          setLastLaunchStatus({
            outcome: msg.payload.launchStatus,
            message: msg.payload.message,
            requestId: msg.payload.requestId
          });
        }
        return;
      }

      if (msg.type === 'error') {
        // Only an error for one of our launches carries a request id (a new PC app).
        if (msg.payload.requestId) {
          setLastLaunchStatus({
            outcome: 'failed',
            message: msg.payload.message,
            requestId: msg.payload.requestId
          });
        }
        if (appsLoading && errorEndsAppsLoading(msg.payload.code)) {
          setAppsLoading(false);
          setAppsError(msg.payload.message);
        }
      }
    },
    [appsLoading]
  );

  const handleAuthenticated = useCallback(
    (info: {
      pcId: string;
      pcName: string;
      deviceId: string;
      credentialVersion: number;
      verifiedTls: boolean;
    }) => {
      setIsRevoked(false);
      const now = Date.now();
      void savedPcsStore
        .updateSavedPc(info.pcId, {
          pcName: info.pcName,
          lastConnectedAt: now,
          ...(info.verifiedTls ? { lastVerifiedAt: now } : {}),
          credentialVersion: info.credentialVersion
        })
        .then((updated) => setSavedPcs(updated))
        .catch(() => {
          // Connection details are refreshed on the next connect; a failed save is not fatal.
        });
    },
    []
  );

  const handleRevoked = useCallback(() => {
    setIsRevoked(true);
    resetAppsState();
  }, [resetAppsState]);

  const {
    status,
    connectionPhase,
    error,
    tlsErrorCode,
    connect: wsConnect,
    disconnect: wsDisconnect,
    send
  } = useWebSocketClient({
    targetPc: activePc,
    autoConnect: hydrated && Boolean(activePc) && !isRevoked,
    onMessage: handleServerMessage,
    onAuthenticated: handleAuthenticated,
    onRevoked: handleRevoked
  });

  const pinningSupport = useMemo(() => getPinningRuntimeSupport(), []);

  useEffect(() => {
    if (status === 'disconnected' || connectionPhase === 'revoked') {
      clearAppsTimeouts();
      setAppsLoading(false);
      setIconsLoading(false);
    }
  }, [status, connectionPhase, clearAppsTimeouts]);

  const requestApps = useCallback(
    (
      optionsOrRefresh?: boolean | { refresh?: boolean; includeIcons?: boolean },
      includeIconsArg?: boolean
    ) => {
      if (status !== 'connected') {
        setAppsError('Connect and authenticate with your PC first.');
        setAppsLoading(false);
        return;
      }
      const refresh =
        typeof optionsOrRefresh === 'boolean'
          ? optionsOrRefresh
          : Boolean(optionsOrRefresh?.refresh);
      const includeIcons =
        typeof optionsOrRefresh === 'boolean'
          ? (includeIconsArg ?? true)
          : (optionsOrRefresh?.includeIcons ?? includeIconsArg ?? true);

      setAppsError(undefined);
      setAppsLoading(true);
      const sent = send({
        type: 'list_apps',
        payload: {
          refresh,
          includeIcons
        }
      });
      if (!sent) {
        setAppsLoading(false);
        setAppsError('Authenticated connection not ready.');
        return;
      }
      if (appsTimeoutRef.current) clearTimeout(appsTimeoutRef.current);
      appsTimeoutRef.current = setTimeout(() => {
        setAppsLoading(false);
        setAppsError('Timed out loading apps from PC.');
      }, 15_000);
    },
    [send, status]
  );

  const requestControls = useCallback(() => {
    if (status !== 'connected') return;
    send({ type: 'list_system_actions' });
    send({ type: 'volume.get' });
    send({ type: 'media.list' });
  }, [send, status]);

  const sendSystemAction = useCallback(
    (action: SystemAction) => send({ type: 'system_action', payload: { action } }),
    [send]
  );

  const setVolumeLevel = useCallback(
    (level: number) => send({ type: 'volume.set', payload: { level: Math.round(level) } }),
    [send]
  );

  const requestMediaPlayers = useCallback(() => send({ type: 'media.list' }), [send]);

  const subscribeMedia = useCallback(() => send({ type: 'media.subscribe' }), [send]);
  const unsubscribeMedia = useCallback(() => send({ type: 'media.unsubscribe' }), [send]);

  const controlMediaPlayer = useCallback(
    (playerId: string, command: MediaCommand) =>
      send({ type: 'media.control', payload: { playerId, command } }),
    [send]
  );

  const seekMediaPlayer = useCallback(
    (playerId: string, positionSec: number) =>
      send({ type: 'media.seek', payload: { playerId, positionSec } }),
    [send]
  );

  // Unanswered asks are counted here, not in the panel, because the panel unmounts and an
  // older PC drops the phone after 5 asks it can't answer.
  const obsAsksRef = useRef<ObsAskTracker>(INITIAL_OBS_ASKS);

  const requestObsState = useCallback(
    (options?: { retry?: boolean; poll?: boolean }): 'sent' | 'held' | 'failed' => {
      if (options?.poll) return send({ type: 'obs.state' }) ? 'sent' : 'failed';
      const retry = options?.retry === true;
      const decision = decideObsAsk(obsAsksRef.current, retry ? 'retry' : 'auto', Date.now());
      if (!decision.send) return 'held';
      const sent = send(
        retry ? { type: 'obs.state', payload: { retry: true } } : { type: 'obs.state' }
      );
      if (!sent) return 'failed';
      obsAsksRef.current = decision.tracker;
      return 'sent';
    },
    [send]
  );

  const obsAsksWaitedOut = useCallback(
    () => hasWaitedOutObsAsk(obsAsksRef.current, Date.now()),
    []
  );

  // What a PC said about OBS belongs to that connection: forget it when the connection ends.
  useEffect(() => {
    if (status !== 'connected') {
      obsAsksRef.current = resetObsAsks();
      setControls((prev) => dropRunningState(dropObsState(prev)));
    }
  }, [status]);

  // Any answer, even "OBS is off", proves this PC understands the message.
  useEffect(() => {
    if (controls.obs !== null) obsAsksRef.current = resetObsAsks();
  }, [controls.obs]);

  const sendObsAction = useCallback(
    (action: ObsAction, target?: string) =>
      send({ type: 'obs.action', payload: { action, target } }),
    [send]
  );

  const sendObsVolume = useCallback(
    (input: string, db: number) => send({ type: 'obs.volume', payload: { input, db } }),
    [send]
  );

  const connect = useCallback(() => {
    setIsRevoked(false);
    wsConnect();
  }, [wsConnect]);

  const connectToPc = useCallback(
    async (pcId: string) => {
      const target = savedPcs.find((p) => p.pcId === pcId);
      if (!target) return;
      setIsRevoked(false);
      resetAppsState();
      setActivePcId(pcId);
      await savedPcsStore.setActivePcId(pcId);
      wsConnect(target);
    },
    [savedPcs, resetAppsState, wsConnect]
  );

  const disconnect = useCallback(() => {
    wsDisconnect();
    resetAppsState();
  }, [wsDisconnect, resetAppsState]);

  const offerToRemoveSupersededPcs = useCallback(
    (saved: SavedPcRecord[], paired: SavedPcRecord) => {
      const superseded = findSupersededPcs(saved, paired);
      if (superseded.length === 0) return;
      const names = superseded.map((item) => `"${item.pcName}"`).join(', ');
      Alert.alert(
        'Replace the old PC entry?',
        `${names} uses the same address as "${paired.pcName}" and may be the same PC after a reset. Remove the old entry to avoid a duplicate?`,
        [
          { text: 'Keep both', style: 'cancel' },
          {
            text: 'Remove old',
            style: 'destructive',
            onPress: () => {
              void (async () => {
                const result = await removeSupersededPcs(saved, superseded);
                setSavedPcs(result.saved);
                if (!result.ok) {
                  Alert.alert(
                    'Cleanup did not finish',
                    'Some old PC entries could not be removed. You can remove them from the PC list.'
                  );
                }
              })();
            }
          }
        ]
      );
    },
    []
  );

  const pairNewPc = useCallback(
    async (qr: PairingQrPayload, code?: string): Promise<SavedPcRecord | null> => {
      pairingHandleRef.current?.cancel();
      setIsRevoked(false);
      setPairingTargetName(qr.pcName);
      setPairingStep('validating_pc');
      setPairingMessage(`Validating pairing details for ${qr.pcName}...`);

      const { deviceName, devicePlatform } = resolveDeviceInfo();
      const handle = startPairingWithPc({
        qr,
        code,
        deviceName,
        devicePlatform,
        onStep: (step, message) => {
          setPairingStep(step);
          setPairingMessage(message ?? null);
        }
      });
      pairingHandleRef.current = handle;

      const result = await handle.promise;
      if (pairingHandleRef.current === handle) {
        pairingHandleRef.current = null;
      }

      if (!result.ok) {
        return null;
      }

      const refreshed = await savedPcsStore.loadSavedPcs();
      setSavedPcs(refreshed);
      resetAppsState();
      setActivePcId(result.pcRecord.pcId);
      await savedPcsStore.setActivePcId(result.pcRecord.pcId);
      wsConnect(result.pcRecord);
      offerToRemoveSupersededPcs(refreshed, result.pcRecord);
      return result.pcRecord;
    },
    [resetAppsState, wsConnect, offerToRemoveSupersededPcs]
  );

  const cancelPairing = useCallback(() => {
    pairingHandleRef.current?.cancel();
    pairingHandleRef.current = null;
  }, []);

  const dismissPairing = useCallback(() => {
    pairingHandleRef.current?.cancel();
    pairingHandleRef.current = null;
    setPairingStep('idle');
    setPairingMessage(null);
    setPairingTargetName(null);
  }, []);

  const forgetPc = useCallback(
    async (pcId: string): Promise<boolean> => {
      let next: SavedPcRecord[];
      try {
        next = await savedPcsStore.forgetPc(pcId);
      } catch {
        Alert.alert(
          'Could not remove PC',
          'Saved PCs could not be read or updated. Nothing was removed.'
        );
        return false;
      }
      if (activePcId === pcId) {
        wsDisconnect();
        resetAppsState();
      }
      setSavedPcs(next);
      if (activePcId === pcId) {
        const nextId = next[0]?.pcId ?? null;
        setActivePcId(nextId);
        try {
          await savedPcsStore.setActivePcId(nextId);
        } catch {
          // The PC is already removed; a stale active id is corrected on next load.
        }
        setIsRevoked(false);
      }
      return true;
    },
    [activePcId, wsDisconnect, resetAppsState]
  );

  const renamePc = useCallback(async (pcId: string, pcName: string) => {
    const trimmed = pcName.trim();
    if (!trimmed) return;
    try {
      const next = await savedPcsStore.updateSavedPc(pcId, { pcName: trimmed });
      setSavedPcs(next);
    } catch {
      Alert.alert(
        'Could not rename PC',
        'Saved PCs could not be read or updated. Nothing was changed.'
      );
    }
  }, []);

  const dismissLegacyNotice = useCallback(() => {
    setLegacyMigration({ migrated: false });
  }, []);

  const value = useMemo<ConnectionContextValue>(
    () => ({
      ip: activePc?.ip ?? '',
      port: activePc?.port ?? 5050,
      status,
      connectionPhase,
      error,
      tlsErrorCode,
      pinningSupport,
      lastLaunchStatus,
      savedPcs,
      activePc,
      legacyMigration,
      isRevoked,
      pairingStep,
      pairingMessage,
      pairingTargetName,
      connect,
      connectToPc,
      disconnect,
      pairNewPc,
      cancelPairing,
      dismissPairing,
      forgetPc,
      renamePc,
      dismissLegacyNotice,
      send,
      controls,
      requestControls,
      sendSystemAction,
      setVolumeLevel,
      requestMediaPlayers,
      subscribeMedia,
      unsubscribeMedia,
      controlMediaPlayer,
      seekMediaPlayer,
      requestObsState,
      obsAsksWaitedOut,
      sendObsAction,
      sendObsVolume,
      apps,
      appsLoading,
      iconsLoading,
      iconsTotal,
      appsError,
      runningIds,
      requestApps
    }),
    [
      activePc,
      status,
      connectionPhase,
      error,
      tlsErrorCode,
      pinningSupport,
      lastLaunchStatus,
      savedPcs,
      legacyMigration,
      isRevoked,
      pairingStep,
      pairingMessage,
      pairingTargetName,
      connect,
      connectToPc,
      disconnect,
      pairNewPc,
      cancelPairing,
      dismissPairing,
      forgetPc,
      renamePc,
      dismissLegacyNotice,
      send,
      controls,
      requestControls,
      sendSystemAction,
      setVolumeLevel,
      requestMediaPlayers,
      subscribeMedia,
      unsubscribeMedia,
      controlMediaPlayer,
      seekMediaPlayer,
      requestObsState,
      obsAsksWaitedOut,
      sendObsAction,
      sendObsVolume,
      apps,
      appsLoading,
      iconsLoading,
      iconsTotal,
      appsError,
      runningIds,
      requestApps
    ]
  );

  return <ConnectionContext.Provider value={value}>{children}</ConnectionContext.Provider>;
};

export const useConnectionContext = () => {
  const ctx = useContext(ConnectionContext);
  if (!ctx) {
    throw new Error('useConnectionContext must be used within ConnectionProvider');
  }
  return ctx;
};
