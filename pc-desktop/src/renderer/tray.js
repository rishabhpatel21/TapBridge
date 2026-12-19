const el = (id) => document.getElementById(id);
const MAX_DEVICES = 4;
const DATA_PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

let currentState = null;

const make = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const renderQrArea = (state) => {
  const area = el('tray-qr-area');
  area.replaceChildren();
  const pairing = state.pairing || {};
  if (pairing.state === 'qr_generated' && DATA_PNG.test(pairing.qrDataUrl || '')) {
    const box = make('div', 'qr-box');
    const img = document.createElement('img');
    img.alt = 'Pairing QR';
    img.src = pairing.qrDataUrl;
    box.appendChild(img);
    area.appendChild(box);
    area.appendChild(make('div', 'qr-caption', 'Scan to pair a new phone'));
    return;
  }
  const btn = make('button', 'wide', 'Show pairing code');
  btn.disabled = state.settings && state.settings.pairingEnabled === false;
  btn.onclick = () => window.tapbridge.startPairing();
  area.appendChild(btn);
};

const renderDevices = (state) => {
  const list = el('tray-devices');
  list.replaceChildren();
  const connected = new Set(state.connectedDeviceIds || []);
  const devices = (state.devices || [])
    .filter((d) => !d.revoked)
    .sort((a, b) => Number(connected.has(b.deviceId)) - Number(connected.has(a.deviceId)))
    .slice(0, MAX_DEVICES);
  if (devices.length === 0) {
    list.appendChild(make('div', 'empty', 'No phones paired yet.'));
    return;
  }
  for (const d of devices) {
    const online = connected.has(d.deviceId);
    const row = make('div', 'device');
    row.appendChild(make('div', 'glyph', (d.name || '?').trim().charAt(0).toUpperCase() || '?'));
    const text = make('div');
    text.appendChild(make('div', 'device-name', d.name));
    text.appendChild(
      make('div', `device-state${online ? ' online' : ''}`, online ? 'Connected' : 'Offline')
    );
    row.appendChild(text);
    list.appendChild(row);
  }
};

const render = (state) => {
  currentState = state;
  const running = state.serverStatus === 'running';
  const online = (state.connectedDeviceIds || []).length;
  el('tray-dot').className =
    `dot ${running ? 'ok' : state.serverStatus === 'error' ? 'err' : ''}`.trim();
  el('tray-title').textContent = running
    ? 'TapBridge is running'
    : state.serverStatus === 'error'
      ? 'TapBridge hit an error'
      : 'TapBridge is starting';
  const pcName = (state.settings && state.settings.pcName) || 'This PC';
  el('tray-sub').textContent = `${pcName} · ${online} ${online === 1 ? 'phone' : 'phones'} online`;
  renderQrArea(state);
  renderDevices(state);
  const pairingEnabled = !state.settings || state.settings.pairingEnabled !== false;
  el('tray-pause').textContent = pairingEnabled ? 'Pause pairing' : 'Resume pairing';
};

el('tray-open').addEventListener('click', () => window.tapbridge.openMain());
el('tray-pause').addEventListener('click', async () => {
  const enabled =
    !currentState || !currentState.settings || currentState.settings.pairingEnabled !== false;
  await window.tapbridge.updateSettings({ pairingEnabled: !enabled });
});

let pinned = false;
el('tray-pin').addEventListener('click', async () => {
  const next = !pinned;
  const res = await window.tapbridge.setTrayPinned(next);
  if (!res || !res.ok) return;
  pinned = next;
  const pin = el('tray-pin');
  pin.setAttribute('aria-pressed', String(pinned));
  pin.textContent = pinned ? 'Pinned' : 'Pin';
  pin.title = pinned ? 'Let this panel close when you click away' : 'Keep this panel open';
});

window.tapbridge.onState(render);
window.tapbridge.getState().then((res) => {
  if (res && res.state) render(res.state);
});
