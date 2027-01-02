const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tapbridge', {
  openMain: () => ipcRenderer.invoke('tapbridge:open-main'),
  setTrayPinned: (pinned) => ipcRenderer.invoke('tapbridge:tray-set-pinned', pinned),
  listMedia: () => ipcRenderer.invoke('tapbridge:media-list'),
  controlMedia: (playerId, command) =>
    ipcRenderer.invoke('tapbridge:media-control', playerId, command),
  getVolume: () => ipcRenderer.invoke('tapbridge:volume-get'),
  setVolume: (level) => ipcRenderer.invoke('tapbridge:volume-set', level),
  getState: () => ipcRenderer.invoke('tapbridge:get-state'),
  onState: (handler) => {
    const listener = (_event, state) => handler(state);
    ipcRenderer.on('state-update', listener);
    return () => ipcRenderer.removeListener('state-update', listener);
  },
  startPairing: (ttlMs) => ipcRenderer.invoke('tapbridge:pairing-start', ttlMs),
  cancelPairing: (sessionId) => ipcRenderer.invoke('tapbridge:pairing-cancel', sessionId),
  approvePairing: (sessionId, replaceDeviceId) =>
    ipcRenderer.invoke('tapbridge:pairing-approve', sessionId, replaceDeviceId),
  rejectPairing: (sessionId) => ipcRenderer.invoke('tapbridge:pairing-reject', sessionId),
  renameDevice: (deviceId, name) => ipcRenderer.invoke('tapbridge:devices-rename', deviceId, name),
  revokeDevice: (deviceId) => ipcRenderer.invoke('tapbridge:devices-revoke', deviceId),
  deleteDevice: (deviceId) => ipcRenderer.invoke('tapbridge:devices-delete', deviceId),
  rotateCredential: (deviceId) => ipcRenderer.invoke('tapbridge:devices-rotate', deviceId),
  configureObs: (settings) => ipcRenderer.invoke('tapbridge:obs-configure', settings),
  testObs: () => ipcRenderer.invoke('tapbridge:obs-test'),
  openLogsFolder: () => ipcRenderer.invoke('tapbridge:logs-open'),
  updateSettings: (settings) => ipcRenderer.invoke('tapbridge:settings-update', settings)
});
