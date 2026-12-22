const el = (id) => document.getElementById(id);
const { cleanPlayers, currentPlayer, describeTrack, playPauseGlyph } = window.TrayMedia;
const MEDIA_POLL_MS = 3000;
const VOLUME_SEND_MS = 150;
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

// ---- Now playing ----
let players = [];
let selectedPlayerId = null;
let volumeBusy = false;
let lastVolumeSent = 0;

const SVG_NS = 'http://www.w3.org/2000/svg';
const PLAY_PATH = 'M7 4.5v15L19.5 12z';
const PAUSE_PATH = 'M6 4.5h4v15H6zM14 4.5h4v15h-4z';

// Draws the play or pause icon as SVG, so it follows the theme and never turns into an emoji.
const setPlayPauseIcon = (button, playing) => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', playing ? PAUSE_PATH : PLAY_PATH);
  svg.appendChild(path);
  button.replaceChildren(svg);
};

const renderMedia = () => {
  const card = el('tray-media');
  const main = currentPlayer(players, selectedPlayerId);
  card.hidden = players.length === 0 && el('tray-volume').dataset.available !== 'yes';
  el('tray-media-app').textContent = main ? main.app : 'Nothing playing';
  el('tray-media-track').textContent = main ? describeTrack(main) || main.state : '';
  const glyph = playPauseGlyph(main);
  const playPause = el('tray-playpause');
  setPlayPauseIcon(playPause, glyph === '\u23f8');
  playPause.setAttribute('aria-label', glyph === '\u23f8' ? 'Pause' : 'Play');
  for (const id of ['tray-prev', 'tray-playpause', 'tray-next']) el(id).disabled = !main;

  const switcher = el('tray-media-switch');
  switcher.replaceChildren();
  switcher.hidden = players.length < 2;
  for (const player of players) {
    const chip = make('button', '', player.app);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(main !== null && main.id === player.id));
    chip.onclick = () => {
      selectedPlayerId = player.id;
      renderMedia();
    };
    switcher.appendChild(chip);
  }
};

const applyPlayers = (res) => {
  if (!res || !res.ok || !res.data) return;
  players = cleanPlayers(res.data.players);
  renderMedia();
};

const sendMedia = async (command) => {
  const main = currentPlayer(players, selectedPlayerId);
  if (!main) return;
  applyPlayers(await window.tapbridge.controlMedia(main.id, command));
};

el('tray-prev').addEventListener('click', () => sendMedia('previous'));
el('tray-playpause').addEventListener('click', () => sendMedia('play_pause'));
el('tray-next').addEventListener('click', () => sendMedia('next'));

const applyVolume = (res) => {
  const slider = el('tray-volume');
  if (!res || !res.ok || !res.data || typeof res.data.level !== 'number') return;
  slider.dataset.available = 'yes';
  if (!volumeBusy) slider.value = String(res.data.level);
  el('tray-volume-value').textContent = `${res.data.level}%`;
  renderMedia();
};

el('tray-volume').addEventListener('input', (event) => {
  volumeBusy = true;
  const level = Number(event.target.value);
  el('tray-volume-value').textContent = `${level}%`;
  const now = Date.now();
  if (now - lastVolumeSent < VOLUME_SEND_MS) return;
  lastVolumeSent = now;
  window.tapbridge.setVolume(level);
});
el('tray-volume').addEventListener('change', async (event) => {
  const level = Number(event.target.value);
  applyVolume(await window.tapbridge.setVolume(level));
  volumeBusy = false;
});

const refreshMedia = async () => {
  if (document.hidden) return;
  const [media, volume] = await Promise.all([
    window.tapbridge.listMedia(),
    window.tapbridge.getVolume()
  ]);
  applyPlayers(media);
  applyVolume(volume);
};
refreshMedia();
setInterval(refreshMedia, MEDIA_POLL_MS);
document.addEventListener('visibilitychange', refreshMedia);
