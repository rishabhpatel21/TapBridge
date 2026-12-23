import {
  app,
  BrowserWindow,
  ipcMain,
  nativeTheme,
  safeStorage,
  screen,
  session,
  shell
} from 'electron';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { spawn, spawnSync } from 'child_process';
import { DesktopStatePayload, PairingActionGuard, enrichStateWithQr } from './desktopBridge';
import { createIpcHandlers } from './ipcHandlers';
import { TrayController, createTray, defaultAssetPath } from './tray';
import { HIDDEN_LAUNCH_FLAG, canConfigureLoginItem, isHiddenLaunch } from './backgroundMode';
import {
  IdentifyTheme,
  createIdentifyController,
  shouldQuitWhenAllWindowsClosed
} from './identifyScreens';

let mainWindow: BrowserWindow | null = null;
let trayController: TrayController | null = null;
let isQuitting = false;
let serverProcess: ReturnType<typeof spawn> | null = null;
let serverGeneration = 0;
let serverReady = false;
const serverReadyResolvers: Array<(ready: boolean) => void> = [];
let restartQueue: Promise<void> = Promise.resolve();
let lastState: DesktopStatePayload | null = null;
let devInsecureOverride = false;
// Longer than the server's 20 s volume command limit, so a cold PowerShell start is not cut off here.
const CONTROL_REQUEST_TIMEOUT_MS = 30_000;
let reqCounter = 0;

// The numbers a phone asks to show on each screen. Electron's screen is only used once the app is ready.
const identifyScreens = createIdentifyController({
  screenApi: {
    screenToDipRect: (window, rect) => screen.screenToDipRect(window, rect),
    getDisplayMatching: (rect) => screen.getDisplayMatching(rect)
  },
  createWindow: (options) => new BrowserWindow(options),
  getTheme: readIdentifyTheme,
  readFont: () => {
    try {
      return fs.readFileSync(
        path.join(__dirname, '../src/renderer/fonts/geist-latin-wght-normal.woff2')
      );
    } catch {
      return null;
    }
  }
});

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
      log(
        'Failed to decrypt safeStorage master key:',
        err instanceof Error ? err.message : String(err)
      );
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
    systemActions: { media: true, volume: true, power: false, apps: false, windows: false },
    obs: { enabled: false, port: 4455, hasPassword: false },
    maxConnectionsPerDevice: 3,
    maxGlobalConnections: 24,
    secretStorageBackend: safeStorage.isEncryptionAvailable()
      ? 'electron-safeStorage'
      : 'os-native',
    port: 5050,
    ips: getLocalIps()
  }
});

const pushStateToRenderer = (state: DesktopStatePayload) => {
  lastState = state;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state-update', state);
  }
  trayController?.sendState(state);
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
  if (
    (!serverProcess || !serverProcess.connected || !serverReady) &&
    payload.action !== 'state.get'
  ) {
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
    }, CONTROL_REQUEST_TIMEOUT_MS);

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

    if (record.type === 'control.event' && record.event === 'screens.identify') {
      void identifyScreens.handleEvent(record.screens);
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

const showMainWindow = () => {
  trayController?.hidePopover();
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
};

const registerIpcHandlers = () => {
  const handlers = createIpcHandlers({
    sendControlRequest,
    pairingGuard,
    getLastState: () => lastState,
    setLastState: (state) => {
      lastState = state;
    },
    buildFallbackState,
    pushStateToRenderer,
    showMainWindow,
    setTrayPinned: (pinned) => trayController?.setPinned(pinned),
    isPackaged: () => app.isPackaged,
    getInsecureDevOverride: () => devInsecureOverride,
    setInsecureDevOverride: (value) => {
      devInsecureOverride = value;
    },
    restartServer: async () => {
      await startServer();
      await waitForServerIpc(4000);
    },
    openLogsFolder: async () => {
      const logsDir = path.join(app.getPath('userData'), 'logs');
      fs.mkdirSync(logsDir, { recursive: true });
      return shell.openPath(logsDir);
    }
  });
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, (_evt, ...args) => handler(...args));
  }
};

/** The theme the desktop app shows: its own choice if the window exists, else the system's. */
async function readIdentifyTheme(): Promise<IdentifyTheme> {
  const fallback: IdentifyTheme = nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  const win = mainWindow;
  if (!win || win.isDestroyed()) return fallback;
  try {
    const value: unknown = await win.webContents.executeJavaScript(
      "document.documentElement.getAttribute('data-theme')"
    );
    return value === 'light' || value === 'dark' ? value : fallback;
  } catch {
    return fallback;
  }
}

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

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });

  // With a tray icon, closing the window keeps the server running in the tray.
  mainWindow.on('close', (event) => {
    if (trayController && !isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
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

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, callback) => {
    callback(false);
  });
  registerIpcHandlers();
  let startHidden = false;
  try {
    trayController = createTray({
      preloadPath: path.join(__dirname, '../src/preload.js'),
      pagePath: path.join(__dirname, '../src/renderer/tray.html'),
      iconPath: defaultAssetPath('tray.png'),
      showMain: showMainWindow,
      quit: () => app.quit(),
      loginItem: canConfigureLoginItem({ platform: process.platform, isPackaged: app.isPackaged })
        ? {
            isEnabled: () => app.getLoginItemSettings().openAtLogin,
            setEnabled: (enabled) =>
              app.setLoginItemSettings({
                openAtLogin: enabled,
                args: enabled ? [HIDDEN_LAUNCH_FLAG] : []
              })
          }
        : undefined
    });
    startHidden = isHiddenLaunch(process.argv);
  } catch (error) {
    log(
      'Tray unavailable, closing the window will quit:',
      error instanceof Error ? error.message : error
    );
    trayController = null;
  }
  if (!startHidden) {
    createWindow();
  }
  startServer();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  // The screen numbers closing must not quit a tray app that has no other window.
  const cardsJustClosed = identifyScreens.takeRecentlyClosed() && trayController !== null;
  if (shouldQuitWhenAllWindowsClosed({ platform: process.platform, cardsJustClosed })) {
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  identifyScreens.closeAll();
  trayController?.destroy();
  stopServer();
});

// Keep a single running copy; a second launch brings the existing window forward.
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
