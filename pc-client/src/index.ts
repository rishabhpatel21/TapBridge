import fs from 'fs';
import path from 'path';
import os from 'os';
import https from 'https';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import qrcode from 'qrcode-terminal';
import {
  ActivityEntry,
  ClientMessage,
  ControlRequest,
  DesktopSettingsSnapshot,
  DesktopStateSnapshot,
  DiscoveredApp,
  Screen,
  ServerConfig,
  ServerMessage
} from './types';
import {
  DiscoveredAppInternal,
  canLoadIcon,
  discoverAppsAsync,
  iconPathToDataUri
} from './appDiscovery';
import {
  LaunchResult,
  ResolvedLauncher,
  disambiguateDiscoveredApps,
  executeLauncher,
  resolveLauncher,
  validateWebsiteUrl
} from './launcher';
import { MasterKeyProvider, SecureSecretStore } from './secureStore';
import { loadOrCreateTlsIdentity } from './tlsIdentity';
import { DeviceRegistry } from './deviceRegistry';
import { PairingManager, PROTOCOL_VERSION } from './pairingManager';
import {
  POWER_ACTION_COOLDOWN_MS,
  validateSystemActionsConfig,
  SystemAction,
  SystemActionResult,
  SystemActionsConfig,
  actionGroup,
  isActionEnabled,
  isAppsEnabled,
  isWindowsEnabled,
  listEnabledActions,
  runSystemAction
} from './systemActions';
import {
  OWNER_SETTINGS_FILE_NAME,
  describeSystemActionsChange,
  loadOwnerSettings,
  mergeSystemActions,
  parseSystemActionsUpdate,
  saveOwnerSettings
} from './ownerSettings';
import {
  DEFAULT_OBS_SETTINGS,
  OBS_PASSWORD_KEY,
  ObsConfigureInput,
  ObsController,
  createObsController,
  parseObsConfigure
} from './obsActions';
import { createLoggerFromEnv } from './logger';
import { ACTIVITY_FILE_NAME, ActivityStore } from './activityStore';
import { createVolumeQueue, VolumeQueue } from './obsVolumeQueue';
import { VolumeController, VolumeResult, isValidVolumeLevel } from './volumeControl';
import {
  MediaControl,
  MediaPlayer,
  MediaResult,
  createMediaControl,
  isMediaCommand,
  isValidPlayerId
} from './mediaSessions';
import { createMediaPushHub } from './mediaPush';
import { AuthMiddleware } from './authMiddleware';
import { parseClientMessage } from './protocol';
import { findRunningAppIds, type ProcessLister } from './runningApps';
import { AppWindows, createAppWindows } from './appWindows';
import { WindowPlacement, createWindowPlacement } from './windowPlacement';
import type { PlaceResult } from './placementTypes';
import {
  IDENTIFY_BUSY_MESSAGE,
  IDENTIFY_COOLDOWN_MS,
  IDENTIFY_FAILED_MESSAGE,
  IDENTIFY_NEEDS_DESKTOP_MESSAGE,
  IDENTIFY_OK_MESSAGE
} from './screens';

export { parseClientMessage } from './protocol';

const CONFIG_PATH = process.env.TAPBRIDGE_CONFIG || path.resolve(process.cwd(), 'config.json');

const logger = createLoggerFromEnv();

const log = (message: string, error?: unknown) => {
  if (error === undefined) logger.info('server', message);
  else logger.warn('server', message, { error });
};

export const loadConfig = (configPath = CONFIG_PATH): ServerConfig => {
  if (!fs.existsSync(configPath)) {
    throw new Error(`Config not found at ${configPath}`);
  }
  const raw = fs.readFileSync(configPath, 'utf-8');
  const parsed = JSON.parse(raw) as ServerConfig;
  if (typeof parsed.port !== 'number' || !parsed.port || !Array.isArray(parsed.launchers)) {
    throw new Error('Invalid config. Expected port and launchers.');
  }
  if (parsed.allowUnregistered) {
    logger.warn(
      'server',
      'Ignoring allowUnregistered=true; arbitrary application targets are disabled.'
    );
  }
  if (
    parsed.allowUnregisteredWebsites !== undefined &&
    typeof parsed.allowUnregisteredWebsites !== 'boolean'
  ) {
    throw new Error('Invalid config. Expected boolean allowUnregisteredWebsites.');
  }
  if (
    parsed.allowPrivateNetworkWebsites !== undefined &&
    typeof parsed.allowPrivateNetworkWebsites !== 'boolean'
  ) {
    throw new Error('Invalid config. Expected boolean allowPrivateNetworkWebsites.');
  }
  validateSystemActionsConfig(parsed.systemActions);

  const seenIds = new Set<string>();
  for (const item of parsed.launchers) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      !item.id.trim() ||
      typeof item.name !== 'string' ||
      !item.name.trim() ||
      (item.kind !== 'app' && item.kind !== 'website') ||
      typeof item.target !== 'string' ||
      !item.target.trim() ||
      (item.args !== undefined &&
        (!Array.isArray(item.args) || item.args.some((a) => typeof a !== 'string')))
    ) {
      throw new Error(`Invalid launcher entry in config: ${JSON.stringify(item)}`);
    }
    if (item.kind === 'website') {
      const checked = validateWebsiteUrl(item.target, {
        allowLoopback: true,
        allowPrivateNetwork: true,
        allowLinkLocal: true,
        allowUnspecified: true
      });
      if (!checked.ok) {
        throw new Error(`Invalid website URL for launcher ${item.id}: ${checked.error}`);
      }
    }
    if (seenIds.has(item.id)) {
      throw new Error(`Duplicate launcher id in config: ${item.id}`);
    }
    seenIds.add(item.id);
  }

  return {
    ...parsed,
    allowUnregistered: false,
    // Ordinary public websites are allowed unless the owner turns them off.
    // Private-network addresses stay blocked unless allowPrivateNetworkWebsites is set.
    allowUnregisteredWebsites: parsed.allowUnregisteredWebsites !== false,
    allowPrivateNetworkWebsites: parsed.allowPrivateNetworkWebsites === true
  };
};

export const getLocalIps = () => {
  const ips = Object.values(os.networkInterfaces())
    .flat()
    .filter((iface) => iface && iface.family === 'IPv4' && !iface.internal)
    .map((iface) => iface?.address)
    .filter(Boolean) as string[];
  const routable = ips.filter((ip) => !ip.startsWith('169.254.'));
  return routable.length > 0 ? routable : ips;
};

function resolveFilePath(value: string) {
  return path.isAbsolute(value) ? value : path.resolve(process.cwd(), value);
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const getAppsSignature = (apps: DiscoveredAppInternal[]) =>
  apps
    .map(
      (app) =>
        `${app.id}:${app.target}:${app.execCommand ?? ''}:${(app.execArgs ?? []).join('\0')}:${
          app.iconPath ?? ''
        }`
    )
    .join('|');

export type TapBridgeServerOptions = {
  config?: ServerConfig;
  /** Tests only: overrides whether this PC counts as able to manage open apps. */
  canManageApps?: boolean;
  dataDir?: string;
  ephemeralSecrets?: boolean;
  masterKeyProvider?: MasterKeyProvider;
  discoverAppsFn?: () => Promise<DiscoveredAppInternal[]>;
  executeLauncherFn?: (launcher: ResolvedLauncher) => Promise<LaunchResult>;
  runSystemActionFn?: (action: SystemAction) => Promise<SystemActionResult>;
  volumeControl?: { get(): Promise<VolumeResult>; set(level: number): Promise<VolumeResult> };
  mediaControl?: MediaControl;
  /** Lists the names of running processes for `list_running`. Tests replace the real scan. */
  processLister?: ProcessLister;
  appWindows?: AppWindows;
  windowPlacement?: WindowPlacement;
  obsController?: ObsController;
  host?: string;
  port?: number;
  disableAutoRefresh?: boolean;
  quiet?: boolean;
  onStateChange?: (state: DesktopStateSnapshot) => void;
};

export const createTapBridgeServer = (options: TapBridgeServerOptions = {}) => {
  const config = options.config ?? loadConfig();
  const dataDir =
    options.dataDir ||
    config.dataDir ||
    process.env.TAPBRIDGE_DATA_DIR ||
    path.join(os.homedir(), '.tapbridge');
  const quiet = options.quiet ?? false;
  if (!quiet && process.env.TAPBRIDGE_LOG_FILE !== '0') {
    try {
      logger.enableFileLogging(path.join(dataDir, 'logs'));
    } catch (error) {
      log('Could not open the log file; logging to the terminal only', error);
    }
  }

  const secretStore = new SecureSecretStore({
    dataDir,
    provider: options.masterKeyProvider,
    ephemeral: options.ephemeralSecrets
  });

  const localIps = getLocalIps();
  const tlsIdentity = loadOrCreateTlsIdentity({
    dataDir,
    secretStore,
    ips: localIps,
    ephemeral: options.ephemeralSecrets
  });

  const requestedInsecure =
    config.insecureDevTransport === true || process.env.TAPBRIDGE_DEV_INSECURE_WS === '1';
  if (requestedInsecure && process.env.NODE_ENV === 'production') {
    throw new Error('Insecure ws-dev transport cannot be enabled when NODE_ENV=production');
  }
  const transportMode: 'wss' | 'ws-dev' = requestedInsecure ? 'ws-dev' : 'wss';

  if (transportMode === 'ws-dev' && !quiet) {
    logger.warn(
      'tls',
      'Running in DEV INSECURE TRANSPORT mode (ws://). Never use this in production.'
    );
  }

  const registry = new DeviceRegistry({
    dataDir,
    secretStore,
    ephemeral: options.ephemeralSecrets
  });

  const security = config.security ?? {};
  const MAX_MESSAGE_BYTES = security.maxMessageBytes ?? 64 * 1024;
  const authMiddleware = new AuthMiddleware(registry, {
    authTimeoutMs: security.authTimeoutMs ?? 15_000,
    maxGlobalConnections: security.maxGlobalConnections ?? 24,
    maxConnectionsPerIp: security.maxConnectionsPerIp ?? 8,
    maxConnectionsPerDevice: security.maxConnectionsPerDevice ?? 3,
    rateLimitWindowMs: security.rateLimitWindowMs ?? 10_000,
    rateLimitMaxMessages: security.rateLimitMaxMessages ?? 80,
    maxInvalidMessages: security.maxInvalidMessages ?? 5
  });

  const ownerSettingsPath = path.join(dataDir, OWNER_SETTINGS_FILE_NAME);
  const persistOwnerSettings = !options.ephemeralSecrets;
  const storedSettings = persistOwnerSettings ? loadOwnerSettings(ownerSettingsPath) : {};
  let systemActionsConfig: SystemActionsConfig = mergeSystemActions(
    config.systemActions,
    storedSettings.systemActions
  );
  let obsSettings = storedSettings.obs ?? DEFAULT_OBS_SETTINGS;
  // Tracked so a snapshot never has to decrypt the vault.
  let obsHasPassword = false;
  let pairingEnabled = config.pairingEnabled ?? true;
  let pairingTtlMs = config.pairingTtlMs ?? 120_000;
  const activityStore = new ActivityStore(path.join(dataDir, ACTIVITY_FILE_NAME), (error) =>
    log('Failed to save activity list', error)
  );

  const pushActivity = (
    kind: ActivityEntry['kind'],
    message: string,
    device?: { deviceId?: string; deviceName?: string; outcome?: ActivityEntry['outcome'] }
  ) => {
    activityStore.add({
      id: crypto.randomBytes(6).toString('hex'),
      ts: Date.now(),
      kind,
      message,
      deviceId: device?.deviceId,
      deviceName: device?.deviceName,
      outcome: device?.outcome
    });
  };

  let tlsServer: https.Server | null = null;
  let wss: WebSocketServer;

  const listenPort = options.port ?? config.port;

  const getActualPort = () => {
    const address = wss.address();
    return typeof address === 'object' && address ? address.port : listenPort;
  };

  const getSettingsSnapshot = (): DesktopSettingsSnapshot => ({
    pcId: tlsIdentity.pcId,
    pcName: tlsIdentity.pcName,
    certFingerprint: tlsIdentity.certFingerprint,
    spkiPin: tlsIdentity.spkiPin,
    pinFormat: tlsIdentity.pinFormat,
    transportMode,
    pairingEnabled,
    pairingTtlMs,
    obs: { ...obsSettings, hasPassword: obsHasPassword },
    systemActions: {
      media: isActionEnabled('media.play_pause', systemActionsConfig),
      volume: isActionEnabled('volume.up', systemActionsConfig),
      power: isActionEnabled('system.lock', systemActionsConfig),
      apps: isAppsEnabled(systemActionsConfig),
      windows: isWindowsEnabled(systemActionsConfig)
    },
    maxConnectionsPerDevice: security.maxConnectionsPerDevice ?? 3,
    maxGlobalConnections: security.maxGlobalConnections ?? 24,
    secretStorageBackend: secretStore.getBackendName(),
    port: getActualPort(),
    ips: localIps
  });

  // Assigned further down; the state snapshot closure below reads it before that assignment.
  // eslint-disable-next-line prefer-const
  let pairingManager: PairingManager;

  const getDesktopStateSnapshot = (): DesktopStateSnapshot => ({
    serverStatus: 'running',
    pairing: pairingManager ? pairingManager.getStatus() : { state: 'idle' },
    devices: registry.listDevices(),
    connectedDeviceIds: authMiddleware.getConnectedDeviceIds(),
    activity: activityStore.list(),
    settings: getSettingsSnapshot()
  });

  const emitDesktopState = () => {
    const snapshot = getDesktopStateSnapshot();
    options.onStateChange?.(snapshot);
    if (typeof process.send === 'function') {
      try {
        process.send({ type: 'control.event', event: 'state.updated', state: snapshot });
      } catch {
        // ignore IPC send error
      }
    }
  };

  const sendMessage = (socket: WebSocket, message: ServerMessage) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify(message));
  };

  pairingManager = new PairingManager({
    registry,
    onStateChange: () => {
      emitDesktopState();
    },
    onExpiredSocket: (sock, sessionId) => {
      pushActivity('pairing', 'Pairing QR session expired');
      sendMessage(sock, {
        type: 'pairing.expired',
        payload: { sessionId, message: 'Pairing session expired' }
      });
      try {
        sock.close(1000, 'Pairing expired');
      } catch {
        // ignore
      }
    }
  });

  const handleListening = () => {
    const actualPort = getActualPort();
    if (!quiet) {
      log(`Server listening on ${transportMode === 'wss' ? 'wss' : 'ws'}://0.0.0.0:${actualPort}`);
      log(`PC Identity: ${tlsIdentity.pcName} (${tlsIdentity.pcId})`);
      log(`Certificate Fingerprint: ${tlsIdentity.certFingerprint}`);
      log(`SPKI Pin (spki-sha256): ${tlsIdentity.spkiPin}`);
      log(`Secret Storage: ${secretStore.getBackendName()}`);
      log(`Local IPs: ${localIps.join(', ')}`);
      if (localIps.length > 0 && pairingEnabled && !process.send) {
        const initial = pairingManager.startSession({
          ip: localIps[0],
          port: actualPort,
          tls: transportMode === 'wss',
          pcId: tlsIdentity.pcId,
          pcName: tlsIdentity.pcName,
          certFingerprint: tlsIdentity.certFingerprint,
          spkiPin: tlsIdentity.spkiPin,
          ttlMs: pairingTtlMs
        });
        if (initial.qrPayload) {
          log('Scan this QR in TapBridge Mobile to pair (requires approval):');
          qrcode.generate(initial.qrPayload, { small: true });
        }
      }
    }
    emitDesktopState();
  };

  const handleListenError = (err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    if (!quiet) {
      logger.error('server', 'Server listen error', { error: message });
    }
    if (typeof process.send === 'function') {
      try {
        process.send({
          type: 'control.event',
          event: 'state.updated',
          state: {
            ...getDesktopStateSnapshot(),
            serverStatus: 'error',
            errorMessage: `Port ${listenPort} listen error: ${message}`
          }
        });
      } catch {
        // ignore IPC error
      }
      setTimeout(() => process.exit(1), 50);
    }
  };

  if (transportMode === 'wss') {
    let keyPem = tlsIdentity.keyPem;
    let certPem = tlsIdentity.certPem;
    let caPem: string | undefined;

    if (config.tls?.keyPath && config.tls?.certPath) {
      const keyPath = resolveFilePath(config.tls.keyPath);
      const certPath = resolveFilePath(config.tls.certPath);
      const caPath = config.tls.caPath ? resolveFilePath(config.tls.caPath) : undefined;
      if (!fs.existsSync(keyPath)) {
        throw new Error(`TLS key not found at ${keyPath}`);
      }
      if (!fs.existsSync(certPath)) {
        throw new Error(`TLS cert not found at ${certPath}`);
      }
      keyPem = fs.readFileSync(keyPath, 'utf8');
      certPem = fs.readFileSync(certPath, 'utf8');
      caPem = caPath ? fs.readFileSync(caPath, 'utf8') : undefined;
    }

    tlsServer = https.createServer({ key: keyPem, cert: certPem, ca: caPem });
    tlsServer.on('error', handleListenError);
    wss = new WebSocketServer({ server: tlsServer, maxPayload: MAX_MESSAGE_BYTES });
    wss.on('error', handleListenError);
    tlsServer.listen(listenPort, options.host, handleListening);
  } else {
    wss = new WebSocketServer({
      port: listenPort,
      host: options.host,
      maxPayload: MAX_MESSAGE_BYTES
    });
    wss.on('error', handleListenError);
    wss.on('listening', handleListening);
  }

  const discoverFn = options.discoverAppsFn ?? (() => discoverAppsAsync());
  const executeFn =
    options.executeLauncherFn ??
    ((launcher: ResolvedLauncher) =>
      executeLauncher(launcher, {
        allowPrivateNetworkWebsites: config.allowPrivateNetworkWebsites === true
      }));

  const runActionFn =
    options.runSystemActionFn ?? ((action: SystemAction) => runSystemAction(action));
  let lastPowerActionAt = 0;
  /** When the last identify was accepted. One limit for all phones together. */
  let lastIdentifyAt = Number.NEGATIVE_INFINITY;
  const volumeControl =
    options.volumeControl ??
    new VolumeController({
      onFailure: (failure) => logger.warn('volume', 'Volume command failed', failure),
      onNote: (note) => logger.warn('volume', 'Volume command reported a problem', { note })
    });

  const mediaControl =
    options.mediaControl ??
    createMediaControl({
      onFailure: (failure) => logger.warn('media', 'Media command failed', failure)
    });

  // Pushes music changes to phones that subscribed; it reads the players only while one is.
  const mediaPush = createMediaPushHub<WebSocket>({
    list: () => mediaControl.list(),
    isEnabled: () => isActionEnabled('media.play_pause', systemActionsConfig),
    send: (socket, players) => {
      if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket)) return;
      sendMessage(socket, { type: 'media.players', payload: { players, push: true } });
    }
  });

  const windowPlacement =
    options.windowPlacement ??
    createWindowPlacement({ isMovingEnabled: () => isWindowsEnabled(systemActionsConfig) });
  // Apps with open windows: list, bring to front, close. Closing needs the owner's "Close apps" choice.
  const appWindows =
    options.appWindows ??
    createAppWindows({
      discoveredApps: async () =>
        (await getDiscoveredApps(false)).map(({ id, name, target }) => ({ id, name, target })),
      isClosingEnabled: () => isAppsEnabled(systemActionsConfig),
      moveWindow: (exePath, screenId, isAllowed) =>
        windowPlacement.moveOpen({ exePath, screenId, isAllowed })
    });
  const canManageApps =
    options.canManageApps ?? (options.appWindows !== undefined || process.platform === 'win32');

  const readObsPassword = (): string | undefined => {
    try {
      return secretStore.getSecret(OBS_PASSWORD_KEY) ?? undefined;
    } catch {
      logger.warn('obs', 'Could not read the saved OBS password');
      return undefined;
    }
  };

  const obsController =
    options.obsController ??
    createObsController({
      getSettings: () => obsSettings,
      getPassword: readObsPassword,
      onFailure: (failure) => logger.warn('obs', 'OBS request failed', failure)
    });
  obsHasPassword = readObsPassword() !== undefined;

  const restoreObsPassword = (previous: string | null) => {
    try {
      if (previous === null) secretStore.deleteSecret(OBS_PASSWORD_KEY);
      else secretStore.setSecret(OBS_PASSWORD_KEY, previous);
    } catch {
      logger.warn('obs', 'Could not put the previous OBS password back');
    }
  };

  /** An unreadable saved password counts as none, so the owner can always save a new one. */
  const readPreviousObsPassword = (): string | null => {
    try {
      return secretStore.getSecret(OBS_PASSWORD_KEY);
    } catch {
      return null;
    }
  };

  /** Saves the password (if it changed) and then the settings file, undoing the first on failure. */
  const saveObsConfiguration = (input: ObsConfigureInput): string | null => {
    let previousPassword: string | null = null;
    const passwordChanges = input.password !== undefined;
    try {
      if (input.password !== undefined) {
        previousPassword = readPreviousObsPassword();
        if (input.password === '') secretStore.deleteSecret(OBS_PASSWORD_KEY);
        else secretStore.setSecret(OBS_PASSWORD_KEY, input.password);
      }
    } catch {
      return 'TapBridge could not save the OBS password on this PC';
    }
    if (!persistOwnerSettings) return null;
    try {
      saveOwnerSettings(ownerSettingsPath, {
        ...loadOwnerSettings(ownerSettingsPath),
        obs: { enabled: input.enabled, port: input.port }
      });
      return null;
    } catch {
      if (passwordChanges) restoreObsPassword(previousPassword);
      return 'TapBridge could not save the OBS settings on this PC';
    }
  };

  const configureObs = (req: Extract<ControlRequest, { action: 'obs.configure' }>) => {
    const parsed = parseObsConfigure(req);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    const { input } = parsed;
    const failure = saveObsConfiguration(input);
    if (failure) return { ok: false, error: failure };
    const wasEnabled = obsSettings.enabled;
    obsSettings = { enabled: input.enabled, port: input.port };
    if (input.password !== undefined) obsHasPassword = input.password !== '';
    obsController.reset();
    if (wasEnabled !== input.enabled) {
      pushActivity('security', `OBS control turned ${input.enabled ? 'on' : 'off'}`, {
        outcome: 'ok'
      });
    }
    emitDesktopState();
    return { ok: true, data: getSettingsSnapshot() };
  };

  const isSocketAllowed = (socket: WebSocket) =>
    socket.readyState === WebSocket.OPEN && authMiddleware.isAuthenticated(socket);

  /**
   * Launches from one connection start in the order they arrived. A launch that has to wait for
   * the move helper must not be overtaken by a plain launch behind it. A launch with nothing
   * before it gets `before: null` and does not wait at all.
   */
  type LaunchQueue = { tail: Promise<void>; pending: number };
  const launchQueues = new WeakMap<WebSocket, LaunchQueue>();
  const enterLaunchQueue = (socket: WebSocket) => {
    const queue = launchQueues.get(socket) ?? { tail: Promise.resolve(), pending: 0 };
    launchQueues.set(socket, queue);
    const before = queue.pending > 0 ? queue.tail : null;
    let finish!: () => void;
    queue.tail = new Promise<void>((resolve) => {
      finish = resolve;
    });
    queue.pending += 1;
    let released = false;
    const release = (): void => {
      if (released) return;
      released = true;
      queue.pending -= 1;
      finish();
    };
    return { before, release };
  };

  type ObsClientMessage = Extract<ClientMessage, { type: 'obs.state' | 'obs.action' }>;

  const handleObsMessage = async (
    socket: WebSocket,
    message: ObsClientMessage,
    deviceId: string | undefined
  ) => {
    try {
      if (message.type === 'obs.action') {
        const { action, target } = message.payload;
        const result = await obsController.run(action, target, () => isSocketAllowed(socket));
        pushActivity('launch', `${result.ok ? 'Ran' : 'Failed to run'} OBS ${action}`, {
          deviceId,
          outcome: result.ok ? 'ok' : 'failed'
        });
        emitDesktopState();
        if (!isSocketAllowed(socket)) return;
        if (!result.ok) {
          sendError(socket, result.message, `obs_${result.code}`);
          return;
        }
        sendMessage(socket, { type: 'obs.result', payload: { action, ok: true } });
      }
      const obsState = await obsController.state(
        message.type === 'obs.state' ? { retry: message.payload?.retry === true } : undefined
      );
      if (!isSocketAllowed(socket)) return;
      sendMessage(socket, { type: 'obs.state', payload: obsState });
    } catch (error) {
      if (!quiet) log('OBS request failed', error);
      if (isSocketAllowed(socket)) sendError(socket, 'OBS request failed', 'obs_failed');
    }
  };

  /** One OBS message at a time per connection, so replies come back in the order asked. */
  const obsQueues = new WeakMap<WebSocket, Promise<void>>();
  const enqueueObsMessage = (
    socket: WebSocket,
    message: ObsClientMessage,
    deviceId: string | undefined
  ): Promise<void> => {
    const run = () => handleObsMessage(socket, message, deviceId);
    const step = (obsQueues.get(socket) ?? Promise.resolve()).then(run, run);
    obsQueues.set(socket, step);
    return step;
  };

  /**
   * Volume changes skip the OBS queue above, so a drag never delays a state or action request.
   * Each phone has its own pacing; the newest value per input is the one that is sent.
   */
  const obsVolumeQueues = new WeakMap<WebSocket, VolumeQueue>();
  const submitObsVolume = (socket: WebSocket, input: string, db: number) => {
    let queue = obsVolumeQueues.get(socket);
    if (!queue) {
      queue = createVolumeQueue({
        send: async (name, level) => {
          try {
            const result = await obsController.setVolume(name, level, () =>
              isSocketAllowed(socket)
            );
            if (result.ok || !isSocketAllowed(socket)) return;
            sendError(socket, result.message, `obs_${result.code}`);
          } catch (error) {
            if (!quiet) log('OBS volume change failed', error);
            if (isSocketAllowed(socket)) sendError(socket, 'OBS request failed', 'obs_failed');
          }
        }
      });
      obsVolumeQueues.set(socket, queue);
    }
    queue.submit(input, db);
  };

  const APP_CACHE_TTL_MS = 60_000;
  const APP_REFRESH_MS = 60_000;
  let cachedApps: DiscoveredAppInternal[] | null = null;
  let cachedAppsAt = 0;
  let appsSignature = '';
  const iconDataCache = new Map<string, string>();

  const sendError = (socket: WebSocket, message: string, code?: string, requestId?: string) => {
    sendMessage(socket, {
      type: 'error',
      payload: { code, message, ...(requestId ? { requestId } : {}) }
    });
  };

  const broadcastAuthenticated = (message: ServerMessage) => {
    const payload = JSON.stringify(message);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN && authMiddleware.isAuthenticated(client)) {
        client.send(payload);
      }
    }
  };

  const getDiscoveredApps = async (forceRefresh = false): Promise<DiscoveredAppInternal[]> => {
    const now = Date.now();
    const cacheValid = cachedApps && now - cachedAppsAt < APP_CACHE_TTL_MS;

    if (!forceRefresh && cacheValid) {
      return cachedApps ?? [];
    }

    const apps = disambiguateDiscoveredApps(await discoverFn(), config.launchers);
    cachedApps = apps;
    cachedAppsAt = Date.now();
    appsSignature = getAppsSignature(apps);
    const activeIds = new Set(apps.map((app) => app.id));
    for (const id of iconDataCache.keys()) {
      if (!activeIds.has(id)) {
        iconDataCache.delete(id);
      }
    }
    return apps;
  };

  let refreshInFlight = false;
  const refreshAppsCache = async () => {
    if (refreshInFlight) return;
    refreshInFlight = true;
    try {
      const apps = disambiguateDiscoveredApps(await discoverFn(), config.launchers);
      const signature = getAppsSignature(apps);
      if (signature === appsSignature) return;
      cachedApps = apps;
      cachedAppsAt = Date.now();
      appsSignature = signature;
      iconDataCache.clear();
      broadcastAuthenticated({
        type: 'apps_changed',
        payload: { total: apps.length }
      } satisfies ServerMessage);
      if (!quiet) log(`Apps changed. Found ${apps.length} apps.`);
    } catch (error) {
      if (!quiet) log('Failed to refresh apps', error);
    } finally {
      refreshInFlight = false;
    }
  };

  const toPublicApps = (apps: DiscoveredAppInternal[]): DiscoveredApp[] =>
    apps.map((app) => ({
      id: app.id,
      name: app.name,
      target: app.target,
      icon: iconDataCache.has(app.id) ? { dataUri: iconDataCache.get(app.id) } : undefined
    }));

  const countAppsWithIcons = (apps: DiscoveredAppInternal[]) =>
    apps.reduce((count, app) => count + (canLoadIcon(app.iconPath) ? 1 : 0), 0);

  const streamIcons = (socket: WebSocket, apps: DiscoveredAppInternal[]) => {
    const candidates = apps.filter((app) => canLoadIcon(app.iconPath));
    const total = candidates.length;
    if (total === 0) {
      sendMessage(socket, { type: 'app_icons_done', payload: { total } });
      return;
    }

    const queue = candidates.filter((app) => !iconDataCache.has(app.id));
    if (queue.length === 0) {
      sendMessage(socket, { type: 'app_icons_done', payload: { total } });
      return;
    }

    const BATCH_SIZE = 8;
    let index = 0;
    const MAX_BUFFERED_BYTES = 512 * 1024;

    const sendBatch = () => {
      if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket)) return;
      if (socket.bufferedAmount > MAX_BUFFERED_BYTES) {
        setTimeout(sendBatch, 60);
        return;
      }

      const icons: { id: string; dataUri: string }[] = [];
      for (; index < queue.length && icons.length < BATCH_SIZE; index += 1) {
        const app = queue[index];
        const dataUri = iconPathToDataUri(app.iconPath);
        if (dataUri) {
          iconDataCache.set(app.id, dataUri);
          icons.push({ id: app.id, dataUri });
        }
      }

      if (icons.length > 0) {
        sendMessage(socket, { type: 'app_icons', payload: { icons } });
      }

      if (index < queue.length) {
        setTimeout(sendBatch, 25);
      } else {
        sendMessage(socket, { type: 'app_icons_done', payload: { total } });
      }
    };

    sendBatch();
  };

  wss.on('connection', (socket, req) => {
    const remoteIp = req.socket.remoteAddress || 'unknown';
    const limitCheck = authMiddleware.canAcceptConnection(remoteIp);
    if (!limitCheck.ok) {
      sendError(socket, limitCheck.reason, 'connection_limit');
      socket.close(1008, limitCheck.reason);
      return;
    }

    if (!quiet) logger.info('auth', 'Client connected', { ip: remoteIp });

    const ctx = authMiddleware.registerConnection(socket, remoteIp, (timedOutSocket) => {
      sendMessage(timedOutSocket, {
        type: 'auth.failed',
        payload: { code: 'timeout', message: 'Authentication timed out' }
      });
      timedOutSocket.close(1008, 'Authentication timeout');
    });

    sendMessage(socket, {
      type: 'connection.status',
      payload: {
        state: 'connected',
        pcId: tlsIdentity.pcId,
        pcName: tlsIdentity.pcName,
        certFingerprint: tlsIdentity.certFingerprint,
        spkiPin: tlsIdentity.spkiPin,
        pinFormat: tlsIdentity.pinFormat,
        protocolVersion: PROTOCOL_VERSION,
        transport: transportMode
      }
    });

    sendMessage(socket, {
      type: 'auth.challenge',
      payload: {
        nonce: ctx.authNonce,
        pcId: tlsIdentity.pcId,
        pcName: tlsIdentity.pcName,
        certFingerprint: tlsIdentity.certFingerprint,
        spkiPin: tlsIdentity.spkiPin,
        pinFormat: tlsIdentity.pinFormat,
        protocolVersion: PROTOCOL_VERSION
      }
    });

    socket.on('message', async (data) => {
      if (!authMiddleware.checkRateLimit(socket)) {
        sendError(socket, 'Rate limit exceeded', 'rate_limited');
        socket.close(1008, 'Rate limit');
        return;
      }

      const raw = typeof data === 'string' ? data : data.toString();
      if (Buffer.byteLength(raw, 'utf8') > MAX_MESSAGE_BYTES) {
        sendError(socket, 'Message too large', 'message_too_large');
        socket.close(1009, 'Message too large');
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        sendError(socket, 'Invalid message', 'invalid_json');
        if (authMiddleware.recordInvalid(socket)) socket.close(1008, 'Policy violation');
        return;
      }

      if (!isObject(parsed)) {
        sendError(socket, 'Invalid message', 'invalid_message');
        if (authMiddleware.recordInvalid(socket)) socket.close(1008, 'Policy violation');
        return;
      }

      const validation = parseClientMessage(parsed);
      if (!validation.ok) {
        sendError(socket, validation.error, 'invalid_schema');
        if (authMiddleware.recordInvalid(socket)) socket.close(1008, 'Policy violation');
        return;
      }

      const message = validation.message;

      if (message.type === 'pairing.code_start') {
        if (!pairingEnabled) {
          sendError(socket, 'Pairing is currently disabled on this PC', 'pairing_disabled');
          return;
        }
        const params = pairingManager.getCodeParams();
        if (!params) {
          sendError(socket, 'No pairing code is showing on this PC', 'no_code_session');
          if (authMiddleware.recordInvalid(socket)) socket.close(1008, 'Pairing policy violation');
          return;
        }
        sendMessage(socket, { type: 'pairing.code_params', payload: params });
        return;
      }

      if (message.type === 'pairing.request' || message.type === 'pairing.code_request') {
        if (!pairingEnabled) {
          sendError(socket, 'Pairing is currently disabled on this PC', 'pairing_disabled');
          return;
        }
        const res =
          message.type === 'pairing.code_request'
            ? pairingManager.submitCodeRequest({ ...message.payload, socket, remoteIp })
            : pairingManager.submitRequest({ ...message.payload, socket, remoteIp });
        if (!res.ok) {
          pushActivity('security', `Rejected pairing request (${res.code})`);
          emitDesktopState();
          sendError(socket, res.message, res.code);
          if (authMiddleware.recordInvalid(socket)) socket.close(1008, 'Pairing policy violation');
          return;
        }
        authMiddleware.enterPairingMode(socket);
        pushActivity('pairing', `Pairing requested by ${message.payload.deviceName}`, {
          deviceName: message.payload.deviceName
        });
        sendMessage(socket, {
          type: 'pairing.status',
          payload: {
            sessionId: message.payload.sessionId,
            state: 'pending_approval',
            message: 'Waiting for PC owner approval'
          }
        });
        emitDesktopState();
        return;
      }

      if (message.type === 'auth.response') {
        const authRes = authMiddleware.authenticate(socket, {
          deviceId: message.payload.deviceId,
          nonce: message.payload.nonce,
          proof: message.payload.proof,
          certFingerprint: tlsIdentity.spkiPin
        });
        if (!authRes.ok) {
          pushActivity('security', `Authentication failed (${authRes.code})`, {
            deviceId: message.payload.deviceId
          });
          emitDesktopState();
          sendMessage(socket, {
            type: 'auth.failed',
            payload: { code: authRes.code, message: authRes.message }
          });
          if (
            authRes.code === 'revoked' ||
            authRes.code === 'rate_limited' ||
            authMiddleware.recordInvalid(socket)
          ) {
            socket.close(1008, authRes.code);
          }
          return;
        }

        pushActivity('auth', `Device connected: ${authRes.device.name}`, {
          deviceId: authRes.device.deviceId,
          deviceName: authRes.device.name
        });
        emitDesktopState();
        sendMessage(socket, {
          type: 'auth.success',
          payload: {
            deviceId: authRes.device.deviceId,
            deviceName: authRes.device.name,
            pcId: tlsIdentity.pcId,
            pcName: tlsIdentity.pcName,
            credentialVersion: authRes.device.credentialVersion
          }
        });
        return;
      }

      // All remaining operations require an authenticated device connection.
      if (!authMiddleware.isAuthenticated(socket)) {
        sendError(socket, 'Unauthorized: device authentication required', 'unauthorized');
        if (authMiddleware.recordInvalid(socket)) socket.close(1008, 'Unauthorized');
        return;
      }

      const authCtx = authMiddleware.getContext(socket);

      if (message.type === 'ping') {
        sendMessage(socket, { type: 'pong', payload: { ts: Date.now() } });
        return;
      }

      if (message.type === 'list_apps') {
        const includeIcons = message.payload?.includeIcons ?? false;
        const refresh = message.payload?.refresh ?? false;
        const started = Date.now();
        try {
          const appsInternal = await getDiscoveredApps(refresh);
          if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket))
            return;
          const apps = toPublicApps(appsInternal);
          const iconsTotal = countAppsWithIcons(appsInternal);
          sendMessage(socket, { type: 'apps', payload: { apps, iconsTotal } });
          if (!quiet)
            log(`Sent ${apps.length} apps (icons: ${iconsTotal}) in ${Date.now() - started}ms`);
          if (includeIcons) {
            streamIcons(socket, appsInternal);
          }
        } catch (error) {
          if (!quiet) log('Failed to list apps', error);
          sendError(socket, 'Failed to list apps');
        }
        return;
      }

      if (message.type === 'list_running') {
        // Built before the scan, so a slow or failed scan still tells the phone what it can manage.
        const manage = canManageApps
          ? {
              manage: {
                close: isAppsEnabled(systemActionsConfig),
                screens: true as const,
                move: isWindowsEnabled(systemActionsConfig)
              }
            }
          : {};
        let ids: string[] = [];
        try {
          const appsInternal = await getDiscoveredApps(false);
          ids = await findRunningAppIds(
            appsInternal.map(({ id, name, target }) => ({ id, name, target })),
            process.platform,
            options.processLister
          );
        } catch (error) {
          if (!quiet) log('Failed to list running apps', error);
        }
        if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket)) return;
        sendMessage(socket, { type: 'running', payload: { ids, ...manage } });
        return;
      }

      if (message.type === 'running.list') {
        if (!canManageApps) {
          sendError(socket, 'This PC cannot list open apps', 'unsupported_platform');
          return;
        }
        try {
          const { apps, screens } = await appWindows.snapshot();
          if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket))
            return;
          sendMessage(socket, {
            type: 'running.apps',
            payload: {
              apps,
              close: isAppsEnabled(systemActionsConfig),
              move: isWindowsEnabled(systemActionsConfig),
              screens
            }
          });
        } catch {
          if (!quiet) log('Failed to list open apps');
          sendError(socket, "Couldn't read the apps open on your PC.", 'running_failed');
        }
        return;
      }

      if (message.type === 'screens.identify') {
        if (!canManageApps) {
          sendError(socket, 'This PC cannot list screens', 'unsupported_platform');
          return;
        }
        const answer = (ok: boolean, text: string): void =>
          sendMessage(socket, {
            type: 'screens.identify.result',
            payload: { ok, message: text }
          });
        if (typeof process.send !== 'function') {
          answer(false, IDENTIFY_NEEDS_DESKTOP_MESSAGE);
          return;
        }
        const startedAt = Date.now();
        if (startedAt - lastIdentifyAt < IDENTIFY_COOLDOWN_MS) {
          answer(false, IDENTIFY_BUSY_MESSAGE);
          return;
        }
        lastIdentifyAt = startedAt;
        let screens: Screen[];
        try {
          screens = (await appWindows.snapshot(true)).screens;
        } catch {
          screens = [];
        }
        // The phone may have left or been revoked while the screens were read.
        if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket)) return;
        if (screens.length === 0 || typeof process.send !== 'function') {
          answer(false, IDENTIFY_FAILED_MESSAGE);
          return;
        }
        try {
          process.send({
            type: 'control.event',
            event: 'screens.identify',
            screens: screens.map(({ number, x, y, width, height }) => ({
              number,
              x,
              y,
              width,
              height
            }))
          });
        } catch {
          answer(false, IDENTIFY_FAILED_MESSAGE);
          return;
        }
        answer(true, IDENTIFY_OK_MESSAGE);
        return;
      }

      if (message.type === 'running.action') {
        if (!canManageApps) {
          sendError(socket, 'This PC cannot manage open apps', 'unsupported_platform');
          return;
        }
        const { action, id, screenId } = message.payload;
        const result = await appWindows.run(
          action,
          id,
          () => socket.readyState === WebSocket.OPEN && authMiddleware.isAuthenticated(socket),
          (event) =>
            pushActivity(
              'launch',
              `${event.action === 'close' ? 'Closed' : event.action === 'move' ? 'Moved' : 'Force closed'} ${event.app}: ${event.ok ? 'done' : 'not done'}`,
              { deviceId: authCtx?.deviceId, outcome: event.ok ? 'ok' : 'failed' }
            ),
          screenId
        );
        if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket)) return;
        emitDesktopState();
        sendMessage(socket, {
          type: 'running.result',
          payload: {
            action,
            id,
            ok: result.ok,
            ...(result.code ? { code: result.code } : {}),
            message: result.message
          }
        });
        return;
      }

      if (message.type === 'list_system_actions') {
        sendMessage(socket, {
          type: 'system_actions',
          payload: { actions: listEnabledActions(systemActionsConfig) }
        });
        return;
      }

      if (message.type === 'system_action') {
        const { action } = message.payload;
        if (!isActionEnabled(action, systemActionsConfig)) {
          sendError(socket, 'This action is turned off on the PC', 'action_disabled');
          return;
        }
        if (actionGroup(action) === 'power') {
          const now = Date.now();
          if (now - lastPowerActionAt < POWER_ACTION_COOLDOWN_MS) {
            sendError(socket, 'Please wait a few seconds before trying again', 'action_cooldown');
            return;
          }
          lastPowerActionAt = now;
        }
        const result = await runActionFn(action);
        if (socket.readyState !== WebSocket.OPEN) return;
        pushActivity('launch', `${result.ok ? 'Ran' : 'Failed to run'} ${action}`, {
          deviceId: authCtx?.deviceId,
          outcome: result.ok ? 'ok' : 'failed'
        });
        emitDesktopState();
        if (!result.ok) {
          sendError(socket, result.message, result.code);
          return;
        }
        sendMessage(socket, {
          type: 'status',
          payload: { ok: true, message: result.message }
        });
        return;
      }

      if (message.type === 'volume.get' || message.type === 'volume.set') {
        if (!isActionEnabled('volume.up', systemActionsConfig)) {
          sendError(socket, 'This action is turned off on the PC', 'action_disabled');
          return;
        }
        const result =
          message.type === 'volume.set'
            ? await volumeControl.set(message.payload.level)
            : await volumeControl.get();
        if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket)) return;
        if (!result.ok) {
          sendError(socket, result.message, result.code);
          return;
        }
        sendMessage(socket, { type: 'volume.level', payload: result.reading });
        return;
      }

      if (message.type === 'media.subscribe' || message.type === 'media.unsubscribe') {
        if (message.type === 'media.unsubscribe') {
          mediaPush.unsubscribe(socket);
          return;
        }
        if (!isActionEnabled('media.play_pause', systemActionsConfig)) {
          sendError(socket, 'This action is turned off on the PC', 'action_disabled');
          return;
        }
        mediaPush.subscribe(socket);
        return;
      }

      if (
        message.type === 'media.list' ||
        message.type === 'media.control' ||
        message.type === 'media.seek'
      ) {
        if (!isActionEnabled('media.play_pause', systemActionsConfig)) {
          sendError(socket, 'This action is turned off on the PC', 'action_disabled');
          return;
        }
        let refreshed: MediaPlayer[] | null = null;
        if (message.type === 'media.control' || message.type === 'media.seek') {
          const controlled =
            message.type === 'media.seek'
              ? await mediaControl.seek(message.payload.playerId, message.payload.positionSec)
              : await mediaControl.control(message.payload.playerId, message.payload.command);
          if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket)) {
            return;
          }
          if (!controlled.ok) {
            sendError(socket, controlled.message, controlled.code);
            return;
          }
          refreshed = controlled.value;
        }
        const listed: MediaResult<MediaPlayer[]> = refreshed
          ? { ok: true, value: refreshed }
          : await mediaControl.list();
        if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket)) return;
        if (!listed.ok) {
          sendError(socket, listed.message, listed.code);
          return;
        }
        // Tell the other subscribed phones at once, and keep covers out of this phone's reply
        // when it is subscribed and already holds them.
        mediaPush.offer(listed.value, socket);
        sendMessage(socket, {
          type: 'media.players',
          payload: { players: mediaPush.prepareReply(socket, listed.value), push: true }
        });
        return;
      }

      if (message.type === 'obs.state' || message.type === 'obs.action') {
        await enqueueObsMessage(socket, message, authCtx?.deviceId);
        return;
      }

      if (message.type === 'obs.volume') {
        submitObsVolume(socket, message.payload.input, message.payload.db);
        return;
      }

      if (message.type === 'launch') {
        const turn = enterLaunchQueue(socket);
        try {
          if (turn.before) {
            await turn.before;
            if (!isSocketAllowed(socket)) {
              sendError(
                socket,
                'Unauthorized: device authentication revoked or expired',
                'unauthorized'
              );
              socket.close(1008, 'Unauthorized');
              return;
            }
          }
          const discoveredApps = await getDiscoveredApps(false);
          if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket)) {
            sendError(
              socket,
              'Unauthorized: device authentication revoked or expired',
              'unauthorized'
            );
            socket.close(1008, 'Unauthorized');
            return;
          }
          const resolution = resolveLauncher(message, { config, discoveredApps });
          if (!resolution.ok) {
            sendError(socket, resolution.error, 'launcher_rejected', message.payload.requestId);
            if (authMiddleware.recordInvalid(socket)) socket.close(1008, 'Policy violation');
            return;
          }
          if (socket.readyState !== WebSocket.OPEN || !authMiddleware.isAuthenticated(socket)) {
            sendError(
              socket,
              'Unauthorized: device authentication revoked or expired',
              'unauthorized'
            );
            socket.close(1008, 'Unauthorized');
            return;
          }

          const { place } = message.payload;
          const launcher = resolution.launcher;
          let result: LaunchResult;
          let placed: Promise<PlaceResult | null> | null = null;
          if (place) {
            const run = windowPlacement.run({
              launcher,
              place,
              owner: `${authCtx?.deviceId ?? ''}:${message.payload.id ?? launcher.id}`,
              execute: () => executeFn(launcher),
              isAllowed: () => isSocketAllowed(socket)
            });
            placed = run.placed;
            result = await run.launched;
          } else {
            result = await executeFn(launcher);
          }
          if (socket.readyState !== WebSocket.OPEN) return;

          if (result.status === 'failed') {
            if (!quiet)
              logger.warn('launch', 'Launch failed', {
                app: resolution.launcher.name,
                reason: result.message
              });
            pushActivity('launch', `Failed to launch ${resolution.launcher.name}`, {
              deviceId: authCtx?.deviceId,
              outcome: 'failed'
            });
            emitDesktopState();
            sendError(
              socket,
              result.message,
              result.code ?? 'launch_failed',
              message.payload.requestId
            );
            return;
          }

          pushActivity('launch', `Launched ${resolution.launcher.name}`, {
            deviceId: authCtx?.deviceId,
            outcome: 'ok'
          });
          emitDesktopState();

          sendMessage(socket, {
            type: 'status',
            payload: {
              ok: true,
              launchStatus: result.status,
              message: result.message,
              ...(message.payload.requestId ? { requestId: message.payload.requestId } : {})
            }
          });
          // The move is told apart from the launch, which never waits for it.
          void placed?.then((outcome) => {
            if (!outcome || !isSocketAllowed(socket)) return;
            sendMessage(socket, {
              type: 'place.result',
              payload: {
                id: message.payload.id ?? launcher.id,
                ok: outcome.ok,
                ...(outcome.code ? { code: outcome.code } : {}),
                message: outcome.message
              }
            });
          });
        } finally {
          turn.release();
        }
      }
    });

    socket.on('close', () => {
      obsVolumeQueues.get(socket)?.dispose();
      mediaPush.unsubscribe(socket);
      pairingManager.handleSocketClosed(socket);
      const oldCtx = authMiddleware.getContext(socket);
      authMiddleware.unregisterConnection(socket);
      if (oldCtx?.state === 'AUTHENTICATED' && oldCtx.deviceId) {
        emitDesktopState();
      }
      if (!quiet) log('Client disconnected');
    });
  });

  const handleControlRequest = (
    req: ControlRequest
  ): { ok: boolean; data?: unknown; error?: string } => {
    switch (req.action) {
      case 'state.get':
        return { ok: true, data: getDesktopStateSnapshot() };

      case 'pairing.start': {
        if (!pairingEnabled) {
          return { ok: false, error: 'Pairing is disabled in Settings' };
        }
        const ip = localIps[0] || '127.0.0.1';
        const status = pairingManager.startSession({
          ip,
          port: getActualPort(),
          tls: transportMode === 'wss',
          pcId: tlsIdentity.pcId,
          pcName: tlsIdentity.pcName,
          certFingerprint: tlsIdentity.certFingerprint,
          spkiPin: tlsIdentity.spkiPin,
          ttlMs: req.ttlMs ?? pairingTtlMs
        });
        pushActivity('pairing', 'Generated new pairing QR session');
        emitDesktopState();
        return { ok: true, data: status };
      }

      case 'pairing.cancel': {
        const res = pairingManager.cancelSession(req.sessionId);
        if (res.socket) {
          sendMessage(res.socket, {
            type: 'pairing.cancelled',
            payload: { sessionId: req.sessionId ?? '', message: 'Pairing cancelled on PC' }
          });
        }
        pushActivity('pairing', 'Pairing session cancelled');
        emitDesktopState();
        return { ok: res.ok };
      }

      case 'pairing.approve': {
        const approved = pairingManager.approveSession(req.sessionId, req.replaceDeviceId);
        if (!approved.ok) {
          return { ok: false, error: approved.message };
        }
        if (approved.replacedPrevious) {
          authMiddleware.disconnectDevice(approved.device.deviceId, (sock) => {
            sendMessage(sock, {
              type: 'auth.failed',
              payload: {
                code: 'auth_failed',
                message: 'Device re-paired with a new credential.'
              }
            });
          });
        }
        pushActivity(
          'pairing',
          `${approved.replacedPrevious ? 'Re-paired' : 'Approved pairing for'} ${approved.device.name}`,
          {
            deviceId: approved.device.deviceId,
            deviceName: approved.device.name
          }
        );
        if (approved.socket) {
          sendMessage(approved.socket, {
            type: 'pairing.complete',
            payload: {
              sessionId: req.sessionId,
              deviceId: approved.device.deviceId,
              credential: approved.credential,
              pcId: tlsIdentity.pcId,
              pcName: tlsIdentity.pcName,
              certFingerprint: tlsIdentity.certFingerprint,
              spkiPin: tlsIdentity.spkiPin,
              pinFormat: tlsIdentity.pinFormat,
              protocolVersion: PROTOCOL_VERSION
            }
          });
        }
        emitDesktopState();
        return { ok: true, data: approved.device };
      }

      case 'pairing.reject': {
        const rejected = pairingManager.rejectSession(req.sessionId);
        if (!rejected.ok) {
          return { ok: false, error: 'Pairing session not found or already closed' };
        }
        pushActivity('pairing', 'Rejected incoming pairing request');
        if (rejected.socket) {
          sendMessage(rejected.socket, {
            type: 'pairing.rejected',
            payload: { sessionId: req.sessionId, message: 'Pairing rejected by PC owner' }
          });
        }
        emitDesktopState();
        return { ok: true };
      }

      case 'devices.list':
        return { ok: true, data: registry.listDevices() };

      case 'devices.rename': {
        const updated = registry.renameDevice(req.deviceId, req.name);
        if (!updated) return { ok: false, error: 'Device not found' };
        pushActivity('device', `Renamed device to ${updated.name}`, {
          deviceId: updated.deviceId,
          deviceName: updated.name
        });
        emitDesktopState();
        return { ok: true, data: updated };
      }

      case 'devices.revoke': {
        const revoked = registry.revokeDevice(req.deviceId);
        if (!revoked) return { ok: false, error: 'Device not found' };
        const closedCount = authMiddleware.disconnectDevice(req.deviceId, (sock) => {
          sendMessage(sock, {
            type: 'auth.failed',
            payload: {
              code: 'revoked',
              message: 'Access revoked by PC owner. Pair this device again to reconnect.'
            }
          });
        });
        pushActivity(
          'device',
          `Revoked access for ${revoked.name} (${closedCount} session closed)`,
          {
            deviceId: revoked.deviceId,
            deviceName: revoked.name
          }
        );
        emitDesktopState();
        return { ok: true, data: revoked };
      }

      case 'devices.delete': {
        const closedCount = authMiddleware.disconnectDevice(req.deviceId, (sock) => {
          sendMessage(sock, {
            type: 'auth.failed',
            payload: {
              code: 'revoked',
              message: 'Device deleted by PC owner. Pair this device again to reconnect.'
            }
          });
        });
        const deleted = registry.deleteDevice(req.deviceId);
        if (!deleted) return { ok: false, error: 'Device not found' };
        pushActivity('device', `Deleted device ${deleted.name} (${closedCount} session closed)`, {
          deviceId: deleted.deviceId,
          deviceName: deleted.name
        });
        emitDesktopState();
        return { ok: true, data: deleted };
      }

      case 'devices.rotate_credential': {
        const rotated = registry.rotateCredential(req.deviceId);
        if (!rotated) return { ok: false, error: 'Device not found or already revoked' };
        authMiddleware.disconnectDevice(req.deviceId, (sock) => {
          sendMessage(sock, {
            type: 'auth.failed',
            payload: {
              code: 'auth_failed',
              message: 'Credential rotated by PC owner. Re-pair or update credential.'
            }
          });
        });
        pushActivity('device', `Rotated credential for ${rotated.device.name}`, {
          deviceId: rotated.device.deviceId,
          deviceName: rotated.device.name
        });
        emitDesktopState();
        return { ok: true, data: rotated.device };
      }

      case 'settings.update': {
        if (typeof req.settings.pairingEnabled === 'boolean') {
          pairingEnabled = req.settings.pairingEnabled;
          if (!pairingEnabled) {
            pairingManager.cancelSession(undefined, true);
          }
        }
        if (typeof req.settings.pairingTtlMs === 'number') {
          pairingTtlMs = Math.min(Math.max(req.settings.pairingTtlMs, 30_000), 600_000);
        }
        if (req.settings.systemActions !== undefined) {
          const parsed = parseSystemActionsUpdate(req.settings.systemActions);
          if (!parsed.ok) return { ok: false, error: parsed.error };
          systemActionsConfig = mergeSystemActions(systemActionsConfig, parsed.update);
          if (persistOwnerSettings) {
            try {
              saveOwnerSettings(ownerSettingsPath, {
                ...loadOwnerSettings(ownerSettingsPath),
                systemActions: systemActionsConfig
              });
            } catch (error) {
              log('Failed to save settings', error);
            }
          }
          pushActivity('security', describeSystemActionsChange(parsed.update), {
            outcome: 'ok'
          });
          broadcastAuthenticated({
            type: 'system_actions',
            payload: { actions: listEnabledActions(systemActionsConfig) }
          });
        }
        emitDesktopState();
        return { ok: true, data: getSettingsSnapshot() };
      }

      case 'obs.configure':
        return configureObs(req);

      case 'server.shutdown': {
        if (!quiet) log('Received graceful shutdown control request');
        setTimeout(() => {
          void close().then(() => process.exit(0));
        }, 10);
        return { ok: true };
      }

      default:
        return { ok: false, error: 'Unknown control action' };
    }
  };

  /**
   * Control actions that wait on the PC (media and volume). The desktop app's tray uses them.
   * They are for the PC owner, so they skip the phone-facing on/off switches. Arguments are
   * validated here as well, because this channel is also reachable from tests and tools.
   */
  const handleControlRequestAsync = async (
    req: ControlRequest
  ): Promise<{ ok: boolean; data?: unknown; error?: string }> => {
    switch (req.action) {
      case 'obs.test':
        return { ok: true, data: await obsController.test() };
      case 'media.list': {
        const listed = await mediaControl.list();
        return listed.ok
          ? { ok: true, data: { players: listed.value } }
          : { ok: false, error: listed.message };
      }
      case 'media.control': {
        if (!isValidPlayerId(req.playerId) || !isMediaCommand(req.command)) {
          return { ok: false, error: 'Invalid media request' };
        }
        const controlled = await mediaControl.control(req.playerId, req.command);
        if (!controlled.ok) return { ok: false, error: controlled.message };
        const listed: MediaResult<MediaPlayer[]> = controlled.value
          ? { ok: true, value: controlled.value }
          : await mediaControl.list();
        return listed.ok
          ? { ok: true, data: { players: listed.value } }
          : { ok: false, error: listed.message };
      }
      case 'volume.get':
      case 'volume.set': {
        if (req.action === 'volume.set' && !isValidVolumeLevel(req.level)) {
          return { ok: false, error: 'Invalid volume level' };
        }
        const result =
          req.action === 'volume.set'
            ? await volumeControl.set(req.level)
            : await volumeControl.get();
        return result.ok
          ? { ok: true, data: result.reading }
          : { ok: false, error: result.message };
      }
      default:
        return handleControlRequest(req);
    }
  };

  let refreshTimer: ReturnType<typeof setInterval> | null = null;
  if (!options.disableAutoRefresh) {
    void getDiscoveredApps(true).catch((error) => {
      if (!quiet) log('Initial app discovery failed', error);
    });
    refreshTimer = setInterval(() => {
      void refreshAppsCache();
    }, APP_REFRESH_MS);
  }

  const close = () =>
    new Promise<void>((resolve) => {
      pairingManager.dispose();
      obsController.close();
      windowPlacement.dispose();
      mediaPush.dispose();
      mediaControl.dispose?.();
      activityStore.flush();
      if (refreshTimer) {
        clearInterval(refreshTimer);
        refreshTimer = null;
      }
      for (const client of wss.clients) {
        authMiddleware.unregisterConnection(client);
        client.terminate();
      }
      wss.close(() => {
        if (tlsServer) {
          tlsServer.close(() => resolve());
        } else {
          resolve();
        }
      });
    });

  return {
    wss,
    tlsServer,
    tlsIdentity,
    transportMode,
    secretStore,
    registry,
    pairingManager,
    authMiddleware,
    handleControlRequest,
    handleControlRequestAsync,
    getDesktopStateSnapshot,
    close
  };
};

if (require.main === module) {
  const startCliServer = (masterKeyProvider?: MasterKeyProvider) => {
    const server = createTapBridgeServer({ masterKeyProvider });
    if (typeof process.send === 'function') {
      process.on('message', (msg: unknown) => {
        if (!msg || typeof msg !== 'object') return;
        const req = msg as ControlRequest;
        if (!req.requestId || !req.action) return;
        void server.handleControlRequestAsync(req).then((res) => {
          try {
            process.send?.({
              type: 'control.response',
              requestId: req.requestId,
              ...res
            });
          } catch {
            // ignore IPC error
          }
        });
      });
    }
    process.on('uncaughtException', (error) => {
      logger.error('server', 'Uncaught exception, exiting', { error });
      process.exit(1);
    });
    process.on('unhandledRejection', (reason) => {
      logger.error('server', 'Unhandled promise rejection, exiting', { error: reason });
      process.exit(1);
    });
    process.on('SIGINT', () => {
      log('Shutting down...');
      void server.close().then(() => process.exit(0));
    });
  };

  if (process.argv.includes('--ipc-master') && typeof process.send === 'function') {
    const timer = setTimeout(() => {
      log('Timed out waiting for IPC master key bootstrap');
      process.exit(1);
    }, 5_000);
    const onBootstrap = (msg: unknown) => {
      if (!msg || typeof msg !== 'object') return;
      const record = msg as Record<string, unknown>;
      if (record.type !== 'control.bootstrap') return;
      clearTimeout(timer);
      process.removeListener('message', onBootstrap);
      const rawHex = typeof record.masterKeyHex === 'string' ? record.masterKeyHex.trim() : '';
      let provider: MasterKeyProvider | undefined;
      if (/^[a-f0-9]{64}$/i.test(rawHex)) {
        const buf = Buffer.from(rawHex, 'hex');
        provider = { name: 'electron-safeStorage', loadOrCreateMasterKey: () => buf };
      }
      startCliServer(provider);
    };
    process.on('message', onBootstrap);
    try {
      process.send({ type: 'control.event', event: 'bootstrap.ready' });
    } catch {
      // ignore
    }
  } else {
    startCliServer();
  }
}
