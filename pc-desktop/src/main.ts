import { app, BrowserWindow, ipcMain, Menu, nativeImage, safeStorage, session, Tray } from 'electron';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { spawn, spawnSync } from 'child_process';
import {
  DesktopStatePayload,
  PairingActionGuard,
  clampPairingTtlMs,
  enrichStateWithQr,
  validateDeviceId,
  validateDeviceRenameInput,
  validateSessionId
} from './desktopBridge';
import {
  HIDDEN_LAUNCH_FLAG,
  TRAY_ICON_SIZE_PX,
  canConfigureLoginItem,
  isHiddenLaunch,
  shouldHideOnClose,
  shouldQuitWhenAllWindowsClosed,
  trayTooltip
} from './backgroundMode';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let serverProcess: ReturnType<typeof spawn> | null = null;
let serverGeneration = 0;
let serverReady = false;
let serverReadyResolvers: Array<(ready: boolean) => void> = [];
let restartQueue: Promise<void> = Promise.resolve();
let lastState: DesktopStatePayload | null = null;
let devInsecureOverride = false;
let reqCounter = 0;

const pendingControls = new Map<
  string,
  {
    resolve: (res: { ok: boolean; data?: unknown; error?: string }) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();
const pairingGuard = new PairingActionGuard();

const log = (...args: unknown[]) => {
  // eslint-disable-next-line no-console
  console.log('[TapBridge Desktop]', ...args);
};

const getLocalIps = () => {
  const ips = Object.values(os.networkInterfaces())
    .flat()
    .filter((iface) => iface && iface.family === 'IPv4' && !iface.internal)
    .map((iface) => iface?.address)
    .filter(Boolean) as string[];
  const routable = ips.filter((ip) => !ip.startsWith('169.254.'));
  return routable.length > 0 ? routable : ips;
};

const loadOrCreateElectronMasterKey = (dataDir: string): string | undefined => {
  if (!safeStorage.isEncryptionAvailable()) {
    return undefined;
  }
  const keyFile = path.join(dataDir, 'electron.master.safe');
  fs.mkdirSync(dataDir, { recursive: true });
  if (fs.existsSync(keyFile)) {
    try {
      const sealed = fs.readFileSync(keyFile);
      const rawHex = safeStorage.decryptString(sealed);
      if (/^[a-f0-9]{64}$/i.test(rawHex.trim())) {
        return rawHex.trim();
      }
    } catch (err) {
      log('Failed to decrypt safeStorage master key:', err instanceof Error ? err.message : String(err));
      return undefined;
    }
  }
  const masterHex = crypto.randomBytes(32).toString('hex');
  const sealed = safeStorage.encryptString(masterHex);
  fs.writeFileSync(keyFile, sealed, { mode: 0o600 });
  return masterHex;
};

const buildFallbackState = (
  status: DesktopStatePayload['serverStatus'],
  errorMessage?: string
): DesktopStatePayload => ({
  serverStatus: status,
  errorMessage,
  pairing: { state: 'idle' },
  devices: [],
  connectedDeviceIds: [],
  activity: [],
  settings: {
    pcId: 'pending',
    pcName: os.hostname(),
    certFingerprint: 'Initializing...',
    spkiPin: 'Initializing...',
    pinFormat: 'spki-sha256',
    transportMode: devInsecureOverride ? 'ws-dev' : 'wss',
    pairingEnabled: true,
    pairingTtlMs: 120_000,
    maxConnectionsPerDevice: 3,
    maxGlobalConnections: 24,
    secretStorageBackend: safeStorage.isEncryptionAvailable() ? 'electron-safeStorage' : 'os-native',
    port: 5050,
    ips: getLocalIps()
  }
});

const pushStateToRenderer = (state: DesktopStatePayload) => {
  lastState = state;
  tray?.setToolTip(trayTooltip(state.serverStatus));
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state-update', state);
  }
};

const resolveWaiters = (ready: boolean) => {
  const waiters = serverReadyResolvers.splice(0, serverReadyResolvers.length);
  for (const w of waiters) w(ready);
};

const waitForServerIpc = (timeoutMs = 3500): Promise<boolean> => {
  if (serverProcess && serverProcess.connected && serverReady) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      const idx = serverReadyResolvers.indexOf(onDone);
      if (idx >= 0) serverReadyResolvers.splice(idx, 1);
      resolve(Boolean(serverProcess && serverProcess.connected));
    }, timeoutMs);
    const onDone = (ready: boolean) => {
      clearTimeout(timer);
      resolve(ready);
    };
    serverReadyResolvers.push(onDone);
  });
};

const sendControlRequest = async (
  payload: Record<string, unknown>
): Promise<{ ok: boolean; data?: unknown; error?: string }> => {
  if ((!serverProcess || !serverProcess.connected || !serverReady) && payload.action !== 'state.get') {
    await restartQueue;
    if (!serverProcess || !serverProcess.connected || !serverReady) {
      await waitForServerIpc(3500);
    }
  }
  const proc = serverProcess;
  if (!proc || !proc.connected) {
    return {
      ok: false,
      error: lastState?.errorMessage || 'PC server is not running'
    };
  }
  const requestId = `ctl_${++reqCounter}_${Date.now()}`;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingControls.delete(requestId);
      reject(new Error('Control request timed out'));
    }, 10_000);

    pendingControls.set(requestId, { resolve, reject, timer });
    try {
      proc.send({ ...payload, requestId });
    } catch (err) {
      clearTimeout(timer);
      pendingControls.delete(requestId);
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
};

const rejectAllPendingControls = (reason: string) => {
  for (const [id, pending] of pendingControls.entries()) {
    clearTimeout(pending.timer);
    pending.reject(new Error(reason));
    pendingControls.delete(id);
  }
};

const forceKillProcSync = (proc: ReturnType<typeof spawn> | null) => {
  if (!proc || proc.exitCode !== null || proc.killed) return;
  if (process.platform === 'win32' && proc.pid) {
    spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    proc.kill('SIGKILL');
  }
};

const stopServer = () => {
  const proc = serverProcess;
  serverGeneration += 1;
  serverProcess = null;
  serverReady = false;
  resolveWaiters(false);
  rejectAllPendingControls('Server stopped');
  if (!proc) return;
  proc.removeAllListeners();
  forceKillProcSync(proc);
};

const stopServerAsync = (): Promise<void> => {
  const proc = serverProcess;
  serverGeneration += 1;
  serverProcess = null;
  serverReady = false;
  resolveWaiters(false);
  rejectAllPendingControls('Server restarting');
  if (!proc || proc.exitCode !== null || proc.killed) {
    return Promise.resolve();
  }
  proc.removeAllListeners();

  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    const forceTimer = setTimeout(() => {
      forceKillProcSync(proc);
      setTimeout(finish, 150);
    }, 1200);

    proc.once('exit', () => {
      clearTimeout(forceTimer);
      setTimeout(finish, 80);
    });

    if (proc.connected) {
      try {
        proc.send({ action: 'server.shutdown', requestId: `stop_${Date.now()}` });
      } catch {
        forceKillProcSync(proc);
      }
    } else {
      forceKillProcSync(proc);
    }
  });
};

const spawnServerNow = () => {
  const gen = ++serverGeneration;
  serverReady = false;
  pushStateToRenderer(buildFallbackState('starting'));

  const dataDir = app.getPath('userData');
  const masterKeyHex = loadOrCreateElectronMasterKey(dataDir);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    TAPBRIDGE_DATA_DIR: dataDir
  };
  delete env.TAPBRIDGE_MASTER_KEY;
  if (devInsecureOverride && !app.isPackaged) {
    env.TAPBRIDGE_DEV_INSECURE_WS = '1';
  } else {
    delete env.TAPBRIDGE_DEV_INSECURE_WS;
  }

  let proc: ReturnType<typeof spawn>;
  try {
    if (app.isPackaged) {
      const serverEntry = path.join(process.resourcesPath, 'server', 'dist', 'index.js');
      const serverConfig = path.join(process.resourcesPath, 'server', 'config.json');
      env.TAPBRIDGE_CONFIG = serverConfig;
      env.NODE_ENV = 'production';
      proc = spawn(process.execPath, [serverEntry, '--ipc-master'], {
        env,
        stdio: ['ignore', 'pipe', 'pipe', 'ipc']
      });
    } else {
      const pcClientDir = path.join(__dirname, '../../pc-client');
      const tsNodeBin = path.join(pcClientDir, 'node_modules/ts-node/dist/bin.js');
      const serverSrc = path.join(pcClientDir, 'src/index.ts');
      proc = spawn(process.execPath, [tsNodeBin, '--transpile-only', serverSrc, '--ipc-master'], {
        cwd: pcClientDir,
        env,
        stdio: ['ignore', 'pipe', 'pipe', 'ipc']
      });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log('Failed to spawn server:', message);
    resolveWaiters(false);
    pushStateToRenderer(buildFallbackState('error', `Failed to start server: ${message}`));
    return;
  }

  serverProcess = proc;
  let bootstrapSent = false;

  let stdoutBuffer = '';
  proc.stdout?.on('data', (data) => {
    if (serverGeneration !== gen) return;
    stdoutBuffer += data.toString();
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line) log(line);
    }
  });

  proc.stderr?.on('data', (data) => {
    if (serverGeneration !== gen) return;
    const text = data.toString().trim();
    if (!text) return;
    log('[Server stderr]', text);
  });

  proc.on('message', (msg: unknown) => {
    if (serverProcess !== proc || serverGeneration !== gen) return;
    if (!msg || typeof msg !== 'object') return;
    const record = msg as Record<string, unknown>;

    if (record.type === 'control.event' && record.event === 'bootstrap.ready') {
      if (!bootstrapSent) {
        bootstrapSent = true;
        try {
          proc.send({ type: 'control.bootstrap', masterKeyHex: masterKeyHex ?? '' });
        } catch {
          // ignore send error; child will fail closed on timeout
        }
      }
      return;
    }

    if (record.type === 'control.response' && typeof record.requestId === 'string') {
      const pending = pendingControls.get(record.requestId);
      if (pending) {
        clearTimeout(pending.timer);
        pendingControls.delete(record.requestId);
        pending.resolve({
          ok: Boolean(record.ok),
          data: record.data,
          error: typeof record.error === 'string' ? record.error : undefined
        });
      }
      return;
    }

    if (record.type === 'control.event' && record.event === 'state.updated' && record.state) {
      const rawState = record.state as DesktopStatePayload;
      if (rawState.serverStatus === 'running') {
        serverReady = true;
        resolveWaiters(true);
      }
      void enrichStateWithQr(rawState).then((enriched) => {
        if (serverProcess !== proc || serverGeneration !== gen) return;
        pushStateToRenderer(enriched);
      });
    }
  });

  proc.on('disconnect', () => {
    if (serverProcess !== proc || serverGeneration !== gen) return;
    log('Server IPC channel disconnected');
    serverReady = false;
    resolveWaiters(false);
    rejectAllPendingControls('Server IPC disconnected');
    pushStateToRenderer(buildFallbackState('error', 'Server IPC channel disconnected'));
  });

  proc.on('error', (error) => {
    if (serverProcess !== proc || serverGeneration !== gen) return;
    log('Server process error:', error.message);
    serverReady = false;
    resolveWaiters(false);
    pushStateToRenderer(buildFallbackState('error', `Server error: ${error.message}`));
  });

  proc.on('exit', (code) => {
    if (serverProcess !== proc || serverGeneration !== gen) return;
    serverProcess = null;
    serverReady = false;
    resolveWaiters(false);
    rejectAllPendingControls(`Server exited (code ${code ?? 'unknown'})`);
    const reason =
      lastState?.serverStatus === 'error' && lastState.errorMessage
        ? lastState.errorMessage
        : `Server exited (code ${code ?? 'unknown'})`;
    pushStateToRenderer(buildFallbackState('stopped', reason));
  });
};

const startServer = (): Promise<void> => {
  restartQueue = restartQueue
    .catch(() => {})
    .then(() => stopServerAsync())
    .then(() => {
      spawnServerNow();
    });
  return restartQueue;
};

const registerIpcHandlers = () => {
  ipcMain.handle('tapbridge:get-state', async () => {
    const res = await sendControlRequest({ action: 'state.get' });
    if (res.ok && res.data) {
      const enriched = await enrichStateWithQr(res.data as DesktopStatePayload);
      lastState = enriched;
      return { ok: true, state: enriched };
    }
    return { ok: false, state: lastState ?? buildFallbackState('starting'), error: res.error };
  });

  ipcMain.handle('tapbridge:pairing-start', async (_evt, ttlMs?: unknown) => {
    let safeTtl: number | undefined;
    try {
      safeTtl = clampPairingTtlMs(ttlMs);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid pairing TTL' };
    }
    const res = await sendControlRequest({ action: 'pairing.start', ttlMs: safeTtl });
    if (!res.ok) return res;
    const stateRes = await sendControlRequest({ action: 'state.get' });
    if (stateRes.ok && stateRes.data) {
      pushStateToRenderer(await enrichStateWithQr(stateRes.data as DesktopStatePayload));
    }
    return res;
  });

  ipcMain.handle('tapbridge:pairing-cancel', async (_evt, sessionId?: unknown) => {
    let sid: string | undefined;
    if (sessionId !== undefined && sessionId !== null && sessionId !== '') {
      try {
        sid = validateSessionId(sessionId);
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Invalid session ID' };
      }
    }
    return sendControlRequest({ action: 'pairing.cancel', sessionId: sid });
  });

  ipcMain.handle('tapbridge:pairing-approve', async (_evt, sessionId: unknown) => {
    let sid: string;
    try {
      sid = validateSessionId(sessionId);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid session ID' };
    }
    return pairingGuard.runOnce(sid, () =>
      sendControlRequest({ action: 'pairing.approve', sessionId: sid })
    );
  });

  ipcMain.handle('tapbridge:pairing-reject', async (_evt, sessionId: unknown) => {
    let sid: string;
    try {
      sid = validateSessionId(sessionId);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid session ID' };
    }
    return pairingGuard.runOnce(sid, () =>
      sendControlRequest({ action: 'pairing.reject', sessionId: sid })
    );
  });

  ipcMain.handle('tapbridge:devices-rename', async (_evt, deviceId: unknown, name: unknown) => {
    try {
      const validated = validateDeviceRenameInput(String(deviceId ?? ''), String(name ?? ''));
      return sendControlRequest({ action: 'devices.rename', ...validated });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid input' };
    }
  });

  ipcMain.handle('tapbridge:devices-revoke', async (_evt, deviceId: unknown) => {
    try {
      const validId = validateDeviceId(deviceId);
      return sendControlRequest({ action: 'devices.revoke', deviceId: validId });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid device ID' };
    }
  });

  ipcMain.handle('tapbridge:devices-delete', async (_evt, deviceId: unknown) => {
    try {
      const validId = validateDeviceId(deviceId);
      return sendControlRequest({ action: 'devices.delete', deviceId: validId });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid device ID' };
    }
  });

  ipcMain.handle('tapbridge:devices-rotate', async (_evt, deviceId: unknown) => {
    try {
      const validId = validateDeviceId(deviceId);
      return sendControlRequest({ action: 'devices.rotate_credential', deviceId: validId });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid device ID' };
    }
  });

  ipcMain.handle('tapbridge:settings-update', async (_evt, settings: unknown) => {
    if (!settings || typeof settings !== 'object') {
      return { ok: false, error: 'Invalid settings' };
    }
    const s = settings as Record<string, unknown>;
    if (typeof s.insecureDevTransport === 'boolean') {
      if (s.insecureDevTransport && app.isPackaged) {
        return { ok: false, error: 'Insecure ws:// dev transport is disabled in packaged production builds' };
      }
      if (s.insecureDevTransport !== devInsecureOverride) {
        devInsecureOverride = s.insecureDevTransport;
        await startServer();
        await waitForServerIpc(4000);
        return { ok: true, restarted: true };
      }
    }
    let clampedTtl: number | undefined;
    try {
      clampedTtl = clampPairingTtlMs(s.pairingTtlMs);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid pairing TTL' };
    }
    return sendControlRequest({
      action: 'settings.update',
      settings: {
        pairingEnabled: typeof s.pairingEnabled === 'boolean' ? s.pairingEnabled : undefined,
        pairingTtlMs: clampedTtl
      }
    });
  });
};

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 980,
    height: 680,
    minWidth: 820,
    minHeight: 560,
    backgroundColor: '#0a0f16',
    webPreferences: {
      preload: path.join(__dirname, '../src/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.on('close', (event) => {
    if (shouldHideOnClose({ isQuitting, hasTray: tray !== null })) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  const page = path.join(__dirname, '../src/renderer/index.html');
  mainWindow.loadFile(page);
  mainWindow.webContents.on('did-finish-load', () => {
    if (lastState) {
      mainWindow?.webContents.send('state-update', lastState);
    } else {
      pushStateToRenderer(buildFallbackState('starting'));
    }
  });
};

const resolveTrayIconPath = (): string =>
  app.isPackaged
    ? path.join(process.resourcesPath, 'icon.png')
    : path.join(__dirname, '../build/icon.png');

const showMainWindow = () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
};

const quitApp = () => {
  isQuitting = true;
  app.quit();
};

const isLoginItemEnabled = (): boolean => app.getLoginItemSettings().openAtLogin;

const setLoginItemEnabled = (enabled: boolean) => {
  app.setLoginItemSettings({ openAtLogin: enabled, args: enabled ? [HIDDEN_LAUNCH_FLAG] : [] });
};

const buildTrayMenu = (): Menu => {
  const items: Electron.MenuItemConstructorOptions[] = [
    { label: 'Open TapBridge', click: showMainWindow }
  ];
  if (canConfigureLoginItem({ platform: process.platform, isPackaged: app.isPackaged })) {
    items.push({
      label: 'Start when I sign in',
      type: 'checkbox',
      checked: isLoginItemEnabled(),
      click: (item) => {
        setLoginItemEnabled(item.checked);
      }
    });
  }
  items.push({ type: 'separator' }, { label: 'Quit TapBridge', click: quitApp });
  return Menu.buildFromTemplate(items);
};

const createTray = () => {
  try {
    const icon = nativeImage.createFromPath(resolveTrayIconPath());
    if (icon.isEmpty()) {
      log('Tray icon not found; closing the window will quit the app.');
      return;
    }
    tray = new Tray(icon.resize({ width: TRAY_ICON_SIZE_PX, height: TRAY_ICON_SIZE_PX }));
    tray.setToolTip(trayTooltip(lastState?.serverStatus));
    tray.setContextMenu(buildTrayMenu());
    tray.on('click', showMainWindow);
  } catch (err) {
    tray = null;
    log('Failed to create tray:', err instanceof Error ? err.message : String(err));
  }
};

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, callback) => {
    callback(false);
  });
  registerIpcHandlers();
  createTray();
  if (!(tray && isHiddenLaunch(process.argv))) {
    createWindow();
  }
  startServer();
  app.on('activate', () => {
    showMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (shouldQuitWhenAllWindowsClosed({ platform: process.platform, hasTray: tray !== null })) {
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  stopServer();
});

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showMainWindow);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopServer();
    app.quit();
  });
}
