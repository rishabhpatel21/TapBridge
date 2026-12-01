import { app, BrowserWindow, ipcMain, safeStorage } from 'electron';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { spawn, spawnSync } from 'child_process';
import {
  DesktopStatePayload,
  PairingActionGuard,
  enrichStateWithQr,
  validateDeviceRenameInput
} from './desktopBridge';

let mainWindow: BrowserWindow | null = null;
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
  if (masterKeyHex) {
    env.TAPBRIDGE_MASTER_KEY = masterKeyHex;
  }
  if (devInsecureOverride) {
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
      proc = spawn(process.execPath, [serverEntry], {
        env,
        stdio: ['ignore', 'pipe', 'pipe', 'ipc']
      });
    } else {
      const pcClientDir = path.join(__dirname, '../../pc-client');
      const tsNodeBin = path.join(pcClientDir, 'node_modules/ts-node/dist/bin.js');
      const serverSrc = path.join(pcClientDir, 'src/index.ts');
      proc = spawn(process.execPath, [tsNodeBin, '--transpile-only', serverSrc], {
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
    const safeTtl = typeof ttlMs === 'number' && Number.isFinite(ttlMs) ? ttlMs : undefined;
    const res = await sendControlRequest({ action: 'pairing.start', ttlMs: safeTtl });
    if (!res.ok) return res;
    const stateRes = await sendControlRequest({ action: 'state.get' });
    if (stateRes.ok && stateRes.data) {
      pushStateToRenderer(await enrichStateWithQr(stateRes.data as DesktopStatePayload));
    }
    return res;
  });

  ipcMain.handle('tapbridge:pairing-cancel', async (_evt, sessionId?: unknown) => {
    const sid = typeof sessionId === 'string' ? sessionId : undefined;
    return sendControlRequest({ action: 'pairing.cancel', sessionId: sid });
  });

  ipcMain.handle('tapbridge:pairing-approve', async (_evt, sessionId: unknown) => {
    if (typeof sessionId !== 'string') return { ok: false, error: 'Invalid session ID' };
    return pairingGuard.runOnce(sessionId, () =>
      sendControlRequest({ action: 'pairing.approve', sessionId })
    );
  });

  ipcMain.handle('tapbridge:pairing-reject', async (_evt, sessionId: unknown) => {
    if (typeof sessionId !== 'string') return { ok: false, error: 'Invalid session ID' };
    return pairingGuard.runOnce(sessionId, () =>
      sendControlRequest({ action: 'pairing.reject', sessionId })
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
    if (typeof deviceId !== 'string' || !deviceId.trim()) {
      return { ok: false, error: 'Invalid device ID' };
    }
    return sendControlRequest({ action: 'devices.revoke', deviceId: deviceId.trim() });
  });

  ipcMain.handle('tapbridge:devices-delete', async (_evt, deviceId: unknown) => {
    if (typeof deviceId !== 'string' || !deviceId.trim()) {
      return { ok: false, error: 'Invalid device ID' };
    }
    return sendControlRequest({ action: 'devices.delete', deviceId: deviceId.trim() });
  });

  ipcMain.handle('tapbridge:devices-rotate', async (_evt, deviceId: unknown) => {
    if (typeof deviceId !== 'string' || !deviceId.trim()) {
      return { ok: false, error: 'Invalid device ID' };
    }
    return sendControlRequest({ action: 'devices.rotate_credential', deviceId: deviceId.trim() });
  });

  ipcMain.handle('tapbridge:settings-update', async (_evt, settings: unknown) => {
    if (!settings || typeof settings !== 'object') {
      return { ok: false, error: 'Invalid settings' };
    }
    const s = settings as Record<string, unknown>;
    if (typeof s.insecureDevTransport === 'boolean' && s.insecureDevTransport !== devInsecureOverride) {
      devInsecureOverride = s.insecureDevTransport;
      await startServer();
      await waitForServerIpc(4000);
      return { ok: true, restarted: true };
    }
    return sendControlRequest({
      action: 'settings.update',
      settings: {
        pairingEnabled: typeof s.pairingEnabled === 'boolean' ? s.pairingEnabled : undefined,
        pairingTtlMs: typeof s.pairingTtlMs === 'number' ? s.pairingTtlMs : undefined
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
      nodeIntegration: false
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
  registerIpcHandlers();
  createWindow();
  startServer();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  stopServer();
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopServer();
    app.quit();
  });
}
