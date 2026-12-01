import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useWebSocketClient, ConnectionStatus } from '../hooks/useWebSocketClient';
import { AppEntry, ClientMessage, ServerMessage } from '../types/ws';

const STORAGE_KEY = 'tapbridge_connection_v1';
const DEFAULT_PORT = 5050;

type ConnectionContextValue = {
  ip: string;
  port: number;
  token: string;
  useTls: boolean;
  status: ConnectionStatus;
  lastError?: string;
  apps: AppEntry[];
  appsLoading: boolean;
  iconsLoading: boolean;
  iconsTotal: number;
  appsError?: string;
  connect: (nextIp?: string, nextPort?: number, nextToken?: string, nextUseTls?: boolean) => void;
  disconnect: () => void;
  send: (message: ClientMessage) => boolean;
  requestApps: (includeIcons?: boolean, forceRefresh?: boolean) => void;
  setIp: (value: string) => void;
  setPort: (value: number) => void;
  setToken: (value: string) => void;
  setUseTls: (value: boolean) => void;
};

const ConnectionContext = createContext<ConnectionContextValue | undefined>(undefined);

export const ConnectionProvider = ({ children }: { children: React.ReactNode }) => {
  const [ip, setIp] = useState('');
  const [port, setPort] = useState(DEFAULT_PORT);
  const [token, setToken] = useState('');
  const [useTls, setUseTls] = useState(false);
  const [apps, setApps] = useState<AppEntry[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [iconsLoading, setIconsLoading] = useState(false);
  const [iconsTotal, setIconsTotal] = useState(0);
  const [appsError, setAppsError] = useState<string | undefined>(undefined);
  const [iconCache, setIconCache] = useState<Record<string, string>>({});
  const iconCacheRef = useRef<Record<string, string>>({});
  const [pendingAppsRequest, setPendingAppsRequest] = useState<null | {
    includeIcons: boolean;
    forceRefresh: boolean;
  }>(null);
  const [pendingConnect, setPendingConnect] = useState<null | { ip: string; port: number }>(null);
  const requestAppsRef = useRef<((includeIcons?: boolean, forceRefresh?: boolean) => void) | undefined>(undefined);
  const lastAppsChangeRef = useRef(0);
  const appsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const iconsTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAppsTimeout = useCallback(() => {
    if (appsTimeoutRef.current) {
      clearTimeout(appsTimeoutRef.current);
      appsTimeoutRef.current = null;
    }
  }, []);

  const clearIconsTimeout = useCallback(() => {
    if (iconsTimeoutRef.current) {
      clearTimeout(iconsTimeoutRef.current);
      iconsTimeoutRef.current = null;
    }
  }, []);

  const armIconsTimeout = useCallback(() => {
    clearIconsTimeout();
    iconsTimeoutRef.current = setTimeout(() => {
      setIconsLoading(false);
    }, 15000);
  }, [clearIconsTimeout]);

  const handleMessage = useCallback(
    (message: ServerMessage) => {
      if (message.type === 'apps') {
        clearAppsTimeout();
        const incoming = message.payload.apps;
        const total = message.payload.iconsTotal ?? 0;

        const nextCache = { ...iconCacheRef.current };
        const merged = incoming.map((app) => {
          const serverUri = app.icon?.dataUri;
          if (serverUri) {
            nextCache[app.id] = serverUri;
            return app;
          }
          return nextCache[app.id] ? { ...app, icon: { dataUri: nextCache[app.id] } } : app;
        });

        iconCacheRef.current = nextCache;
        setIconCache(nextCache);
        setApps(merged);
        setAppsError(undefined);
        setAppsLoading(false);
        setIconsTotal(total);

        const loadedCount = merged.filter((app) => Boolean(app.icon?.dataUri)).length;
        if (total === 0 || loadedCount >= total) {
          clearIconsTimeout();
          setIconsLoading(false);
        }
      }

      if (message.type === 'app_icons') {
        const icons = message.payload.icons;
        if (icons.length === 0) return;
        armIconsTimeout();
        const iconMap = new Map(icons.map((icon) => [icon.id, icon.dataUri]));
        const nextCache = { ...iconCacheRef.current };
        for (const icon of icons) {
          nextCache[icon.id] = icon.dataUri;
        }
        iconCacheRef.current = nextCache;
        setIconCache(nextCache);
        setApps((current) =>
          current.map((app) =>
            iconMap.has(app.id) ? { ...app, icon: { dataUri: iconMap.get(app.id)! } } : app
          )
        );
      }

      if (message.type === 'app_icons_done') {
        clearIconsTimeout();
        setIconsLoading(false);
      }
      if (message.type === 'apps_changed') {
        const now = Date.now();
        if (now - lastAppsChangeRef.current < 2000) return;
        lastAppsChangeRef.current = now;
        requestAppsRef.current?.(true, false);
      }
      if (message.type === 'error' && appsLoading) {
        clearAppsTimeout();
        setAppsLoading(false);
        setAppsError(message.payload.message);
      }
      if (message.type === 'error' && iconsLoading) {
        clearIconsTimeout();
        setIconsLoading(false);
        setAppsError(message.payload.message);
      }
    },
    [appsLoading, iconsLoading, clearAppsTimeout, clearIconsTimeout, armIconsTimeout]
  );

  const { status, lastError, connect, disconnect, send } = useWebSocketClient({
    onMessage: handleMessage,
    authToken: token,
    scheme: useTls ? 'wss' : 'ws'
  });

  useEffect(() => {
    if (status !== 'connected') {
      clearAppsTimeout();
      clearIconsTimeout();
      setAppsLoading(false);
      setIconsLoading(false);
    }
  }, [status, clearAppsTimeout, clearIconsTimeout]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (!mounted || !raw) return;
        const parsed = JSON.parse(raw) as { ip?: string; port?: number; token?: string; useTls?: boolean };
        if (parsed.ip) setIp(parsed.ip);
        if (parsed.port) setPort(parsed.port);
        if (parsed.token) setToken(parsed.token);
        if (typeof parsed.useTls === 'boolean') setUseTls(parsed.useTls);
        if (parsed.ip) {
          setPendingConnect({ ip: parsed.ip, port: parsed.port ?? DEFAULT_PORT });
        }
      } catch {
        // ignore
      }
    };

    load();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!pendingConnect) return;
    if (!pendingConnect.ip) {
      setPendingConnect(null);
      return;
    }
    if (!token) {
      setPendingConnect(null);
      return;
    }
    connect(pendingConnect.ip, pendingConnect.port);
    setPendingConnect(null);
  }, [pendingConnect, token, connect]);

  const persist = useCallback(async (nextIp: string, nextPort: number, nextToken: string, nextUseTls: boolean) => {
    await AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ip: nextIp, port: nextPort, token: nextToken, useTls: nextUseTls })
    );
  }, []);

  const connectToServer = useCallback(
    (nextIp = ip, nextPort = port, nextToken = token, nextUseTls = useTls) => {
      setIp(nextIp);
      setPort(nextPort);
      setToken(nextToken);
      setUseTls(nextUseTls);
      if (nextIp) {
        setPendingConnect({ ip: nextIp, port: nextPort });
      }
      persist(nextIp, nextPort, nextToken, nextUseTls);
    },
    [ip, port, token, useTls, persist]
  );

  const requestApps = useCallback(
    (includeIcons = true, forceRefresh = false) => {
      if (status === 'connecting') {
        setPendingAppsRequest({ includeIcons, forceRefresh });
        setAppsError(undefined);
        return;
      }
      if (status !== 'connected') {
        if (!ip) {
          setAppsError('Not connected');
          setAppsLoading(false);
          setIconsLoading(false);
          return;
        }
        setPendingAppsRequest({ includeIcons, forceRefresh });
        setAppsError(undefined);
        connect(ip, port);
        return;
      }
      if (!forceRefresh && includeIcons && apps.length > 0 && iconsTotal > 0) {
        const loadedCount = apps.filter((app) => iconCache[app.id]).length;
        if (loadedCount >= iconsTotal) {
          setAppsLoading(false);
          setIconsLoading(false);
          setAppsError(undefined);
          return;
        }
      }
      const needsAppsResponse = forceRefresh || !includeIcons || apps.length === 0;
      if (includeIcons) {
        if (forceRefresh || apps.length === 0) {
          setAppsLoading(true);
        }
        setIconsLoading(true);
      } else {
        setAppsLoading(true);
      }
      setAppsError(undefined);
      const ok = send({
        type: 'list_apps',
        payload: forceRefresh ? { includeIcons, refresh: true } : { includeIcons }
      });
      if (!ok) {
        setAppsLoading(false);
        setIconsLoading(false);
        setAppsError('Not connected');
        clearAppsTimeout();
        clearIconsTimeout();
        return;
      }

      if (needsAppsResponse) {
        clearAppsTimeout();
        appsTimeoutRef.current = setTimeout(() => {
          setAppsLoading(false);
          setIconsLoading(false);
          setAppsError('No response from PC. Check that the server is running and reachable.');
        }, 20000);
      }
      if (includeIcons) {
        armIconsTimeout();
      }
    },
    [send, status, apps, iconCache, iconsTotal, ip, port, connect, clearAppsTimeout, clearIconsTimeout, armIconsTimeout]
  );

  useEffect(() => {
    requestAppsRef.current = requestApps;
  }, [requestApps]);

  useEffect(() => {
    if (status === 'connected' && pendingAppsRequest) {
      const { includeIcons, forceRefresh } = pendingAppsRequest;
      setPendingAppsRequest(null);
      requestApps(includeIcons, forceRefresh);
    }
  }, [status, pendingAppsRequest, requestApps]);

  const memo = useMemo(
    () => ({
      ip,
      port,
      token,
      useTls,
      status,
      lastError,
      apps,
      appsLoading,
      iconsLoading,
      iconsTotal,
      appsError,
      connect: connectToServer,
      disconnect,
      send,
      requestApps,
      setIp,
      setPort,
      setToken,
      setUseTls
    }),
    [
      ip,
      port,
      token,
      useTls,
      status,
      lastError,
      apps,
      appsLoading,
      iconsLoading,
      iconsTotal,
      appsError,
      connectToServer,
      disconnect,
      send,
      requestApps
    ]
  );

  return <ConnectionContext.Provider value={memo}>{children}</ConnectionContext.Provider>;
};

export const useConnectionContext = () => {
  const ctx = useContext(ConnectionContext);
  if (!ctx) {
    throw new Error('useConnectionContext must be used within ConnectionProvider');
  }
  return ctx;
};
