let currentState = null;
let deviceFilter = 'all';
let selectedDeviceId = null;
let activityFilter = 'all';
let pendingRevokeDeviceId = null;
let pendingDeleteDeviceId = null;
let pendingRenameDeviceId = null;
let approvalBusy = false;
let lastRenderedStageKey = '';

/** The phone assumes this port, so the address shows a port only when it differs. */
const DEFAULT_PORT = 5050;

const viewMeta = {
  overview: ['Activity', 'Device activity, host summary and every app a phone opened on this PC.'],
  devices: [
    'Paired devices',
    'Phones that can open apps on this PC. You can rename, rotate or revoke each one.'
  ],
  pair: [
    'Pair a new phone',
    'Scan the code with the TapBridge app. You will approve the phone here before it connects.'
  ],
  settings: ['Settings', 'PC identity, transport security, and pairing limits']
};

const el = (id) => document.getElementById(id);

// OBS settings. The password is never kept here after a save and is only sent when edited.
const OBS_MIN_PORT = 1024;
const OBS_MAX_PORT = 65535;
const OBS_DEFAULT_SAVED = { enabled: false, port: 4455, hasPassword: false };
let obsSaved = OBS_DEFAULT_SAVED;
let obsPortEdited = false;
let obsPasswordEdited = false;
let obsQueue = Promise.resolve();
let obsTesting = false;

const formatTime = (ts) => {
  if (!ts) return 'Never';
  return new Date(ts).toLocaleString();
};

const shortId = (id) => (id && id.length > 14 ? `${id.slice(0, 12)}...` : id || '-');

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const formatRelative = (ts) => {
  if (!ts) return 'Never';
  const elapsed = Date.now() - ts;
  if (elapsed < MINUTE_MS) return 'Just now';
  if (elapsed < HOUR_MS) return `${Math.floor(elapsed / MINUTE_MS)} min ago`;
  if (elapsed < DAY_MS) return `${Math.floor(elapsed / HOUR_MS)} hr ago`;
  const days = Math.floor(elapsed / DAY_MS);
  if (days < 14) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  return new Date(ts).toLocaleDateString();
};

// "A4 9F 12 7C" from a fingerprint, for a quick visual check.
const shortFingerprint = (fp) => {
  const pairs =
    String(fp || '')
      .replace(/[^0-9a-fA-F]/g, '')
      .toUpperCase()
      .match(/.{2}/g) || [];
  return pairs.length ? pairs.slice(0, 4).join(' ') : '-';
};

const makeEl = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const glyphTile = (name, size) =>
  makeEl(
    'div',
    `glyph-tile ${size || ''}`.trim(),
    (name || '?').trim().charAt(0).toUpperCase() || '?'
  );

const switchView = (viewName) => {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  document.querySelectorAll('.view').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${viewName}`);
  });
  const [title, sub] = viewMeta[viewName] || ['TapBridge', ''];
  el('topbar-title').textContent = title;
  el('topbar-subtitle').textContent = sub;
};

const renderPairingLabel = (state) => {
  const map = {
    idle: ['Idle', 'pill'],
    qr_generated: ['Waiting for Scan', 'pill accent'],
    pairing_requested: ['Device Detected', 'pill warn'],
    pending_approval: ['Approval Requested', 'pill warn'],
    approved: ['Pairing Approved', 'pill ok'],
    paired: ['Pairing Completed', 'pill ok'],
    rejected: ['Pairing Rejected', 'pill danger'],
    expired: ['Pairing Expired', 'pill danger'],
    cancelled: ['Cancelled', 'pill']
  };
  return map[state] || ['Pairing Error', 'pill danger'];
};

const updateCountdown = () => {
  const pairing = currentState?.pairing;
  const fill = el('pair-countdown-fill');
  const bar = fill.parentElement;
  const text = el('pair-countdown-text');
  if (!pairing || pairing.state !== 'qr_generated' || !pairing.expiresAt) {
    if (bar) bar.style.display = 'none';
    fill.style.width = '0%';
    text.style.display = pairing?.state === 'paired' ? 'none' : 'block';
    text.textContent =
      pairing?.message ||
      (pairing?.state === 'pending_approval' ? 'Waiting for your approval...' : '');
    return;
  }
  if (bar) bar.style.display = 'block';
  text.style.display = 'block';
  const remaining = Math.max(0, pairing.expiresAt - Date.now());
  const totalTtl = currentState?.settings?.pairingTtlMs || 120000;
  const pct = Math.min(100, Math.round((remaining / totalTtl) * 100));
  fill.style.width = `${pct}%`;
  const secs = Math.ceil(remaining / 1000);
  const mins = Math.floor(secs / 60);
  const remSecs = String(secs % 60).padStart(2, '0');
  text.textContent =
    remaining > 0 ? `Expires in ${mins}:${remSecs}` : 'Session expired — regenerate QR';
};

const deviceStatus = (d, connectedSet) => {
  if (d.revoked)
    return {
      key: 'revoked',
      label: 'Revoked',
      sub: `Revoked · last seen ${formatRelative(d.lastConnectedAt).toLowerCase()}`
    };
  if (connectedSet.has(d.deviceId))
    return { key: 'online', label: 'Online now', sub: 'Online now' };
  return {
    key: 'offline',
    label: 'Offline',
    sub: `Last seen ${formatRelative(d.lastConnectedAt).toLowerCase()}`
  };
};

const detailItem = (label, value, mono) => {
  const item = makeEl('div');
  item.appendChild(makeEl('div', 'detail-label', label));
  item.appendChild(makeEl('div', `detail-value${mono ? ' mono' : ''}`, value));
  return item;
};

const startRepair = async () => {
  switchView('pair');
  await window.tapbridge.startPairing();
};

const renderDeviceDetail = (state, d, connectedSet) => {
  const panel = el('device-detail');
  panel.replaceChildren();
  if (!d) {
    panel.appendChild(
      makeEl(
        'div',
        'detail-empty',
        state.devices.length === 0
          ? 'No paired devices yet. Pair a phone to see it here.'
          : 'Select a device to see its details.'
      )
    );
    return;
  }
  const status = deviceStatus(d, connectedSet);
  const launches = (state.activity || []).filter(
    (a) => a.kind === 'launch' && a.deviceId === d.deviceId && a.outcome !== 'failed'
  ).length;

  const head = makeEl('div', 'detail-head');
  head.appendChild(glyphTile(d.name, 'lg'));
  const headText = makeEl('div');
  headText.appendChild(makeEl('h2', 'detail-name', d.name));
  headText.appendChild(
    makeEl(
      'span',
      status.key === 'online' ? 'pill ok' : status.key === 'revoked' ? 'pill danger' : 'pill',
      status.label
    )
  );
  head.appendChild(headText);
  panel.appendChild(head);

  const grid = makeEl('div', 'detail-grid');
  grid.appendChild(detailItem('Paired', new Date(d.pairedAt).toLocaleDateString()));
  grid.appendChild(
    detailItem('Last seen', status.key === 'online' ? 'Now' : formatRelative(d.lastConnectedAt))
  );
  grid.appendChild(detailItem('Recent launches', `${launches} ${launches === 1 ? 'app' : 'apps'}`));
  grid.appendChild(detailItem('Fingerprint', shortFingerprint(d.deviceFingerprint), true));
  grid.appendChild(detailItem('Platform', String(d.platform || 'unknown').toUpperCase()));
  grid.appendChild(
    detailItem('Credential', `v${d.credentialVersion} · ${shortId(d.deviceId)}`, true)
  );
  panel.appendChild(grid);

  const actions = makeEl('div', 'detail-actions');
  const addBtn = (label, className, onClick) => {
    const btn = makeEl('button', className, label);
    btn.onclick = onClick;
    actions.appendChild(btn);
  };

  addBtn('Rename', 'btn', () => {
    pendingRenameDeviceId = d.deviceId;
    el('rename-modal-title').textContent = 'Rename / Device Details';
    el('rename-modal-meta').textContent = `ID: ${d.deviceId} · Fingerprint: ${d.deviceFingerprint}`;
    el('rename-device-input').value = d.name;
    el('rename-modal').classList.add('visible');
  });

  if (!d.revoked) {
    addBtn('Rotate key', 'btn', async () => {
      const res = await window.tapbridge.rotateCredential(d.deviceId);
      el('devices-feedback').textContent = res.ok
        ? `Rotated credential for ${d.name}; active sessions closed.`
        : res.error || 'Failed to rotate credential';
    });
    if (status.key !== 'online') addBtn('Re-pair', 'btn', startRepair);
    addBtn('Revoke', 'btn danger', () => {
      pendingRevokeDeviceId = d.deviceId;
      el('revoke-modal-desc').textContent =
        `Revoke access for "${d.name}" (${shortId(d.deviceId)})? Active sessions will close immediately and reconnection will be blocked.`;
      el('revoke-modal').classList.add('visible');
    });
  } else {
    addBtn('Re-pair', 'btn primary', startRepair);
  }

  addBtn('Delete', 'btn danger', () => {
    pendingDeleteDeviceId = d.deviceId;
    el('delete-modal-desc').textContent =
      `Permanently delete "${d.name}" (${shortId(d.deviceId)})? Its credential will be destroyed and any active session will disconnect.`;
    el('delete-modal').classList.add('visible');
  });
  panel.appendChild(actions);
};

const renderDevices = (state) => {
  const container = el('devices-list');
  const query = (el('device-search').value || '').trim().toLowerCase();
  const connectedSet = new Set(state.connectedDeviceIds || []);

  const filtered = (state.devices || []).filter((d) => {
    const isConnected = !d.revoked && connectedSet.has(d.deviceId);
    if (deviceFilter === 'connected' && !isConnected) return false;
    if (deviceFilter === 'disconnected' && (d.revoked || isConnected)) return false;
    if (deviceFilter === 'revoked' && !d.revoked) return false;
    if (query) {
      return d.name.toLowerCase().includes(query) || d.deviceId.toLowerCase().includes(query);
    }
    return true;
  });

  if (!filtered.some((d) => d.deviceId === selectedDeviceId)) {
    selectedDeviceId = filtered.length > 0 ? filtered[0].deviceId : null;
  }

  container.replaceChildren();
  if (filtered.length === 0) {
    container.appendChild(
      makeEl(
        'div',
        'detail-empty',
        state.devices.length === 0 ? 'No paired devices yet.' : 'No matching devices.'
      )
    );
  }
  for (const d of filtered) {
    const status = deviceStatus(d, connectedSet);
    const item = makeEl(
      'button',
      `device-item${d.deviceId === selectedDeviceId ? ' selected' : ''}`
    );
    item.type = 'button';
    item.appendChild(glyphTile(d.name));
    const main = makeEl('div', 'device-item-main');
    main.appendChild(makeEl('div', 'device-name', d.name));
    main.appendChild(makeEl('div', 'device-sub', status.sub));
    item.appendChild(main);
    item.appendChild(
      makeEl(
        'span',
        `device-dot ${status.key === 'online' ? 'online' : status.key === 'revoked' ? 'revoked' : ''}`.trim()
      )
    );
    item.onclick = () => {
      selectedDeviceId = d.deviceId;
      renderDevices(currentState);
    };
    container.appendChild(item);
  }

  renderDeviceDetail(
    state,
    (state.devices || []).find((d) => d.deviceId === selectedDeviceId),
    connectedSet
  );
};

const activityParts = (state, entry) => {
  const device = (state.devices || []).find((d) => d.deviceId === entry.deviceId);
  const who = entry.deviceName || (device && device.name) || '';
  const launchedMatch = /^Launched (.+)$/.exec(entry.message);
  const failedMatch = /^Failed to launch (.+)$/.exec(entry.message);
  if (entry.kind === 'launch' && (launchedMatch || failedMatch)) {
    const target = (launchedMatch || failedMatch)[1];
    return {
      title: `${who || 'A phone'} ${failedMatch ? 'could not open' : 'opened'} ${target}`,
      glyph: target,
      failed: Boolean(failedMatch) || entry.outcome === 'failed',
      badge: failedMatch ? 'Failed' : 'Opened',
      category: failedMatch ? 'failed' : 'opened'
    };
  }
  const isSecurity = entry.kind === 'security';
  return {
    title: entry.message,
    glyph: who || entry.kind,
    failed: isSecurity,
    badge: isSecurity ? 'Security' : entry.kind.charAt(0).toUpperCase() + entry.kind.slice(1),
    category: isSecurity ? 'failed' : 'other'
  };
};

const renderActivity = (state) => {
  const list = el('activity-list');
  const query = (el('activity-search').value || '').trim().toLowerCase();
  list.replaceChildren();
  const entries = (state.activity || [])
    .map((entry) => ({ entry, parts: activityParts(state, entry) }))
    .filter(({ parts }) => activityFilter === 'all' || parts.category === activityFilter)
    .filter(({ parts }) => !query || parts.title.toLowerCase().includes(query));

  if (entries.length === 0) {
    list.appendChild(makeEl('div', 'detail-empty', 'No activity to show yet.'));
    return;
  }
  for (const { entry, parts } of entries) {
    const row = makeEl('div', `activity-entry${parts.failed ? ' failed' : ''}`);
    row.appendChild(glyphTile(parts.glyph, 'sm'));
    const main = makeEl('div', 'activity-main');
    main.appendChild(makeEl('div', 'activity-title', parts.title));
    main.appendChild(makeEl('div', 'activity-time', formatRelative(entry.ts)));
    row.appendChild(main);
    row.appendChild(
      makeEl(
        'span',
        parts.failed ? 'pill danger' : parts.category === 'opened' ? 'pill ok' : 'pill',
        parts.badge
      )
    );
    list.appendChild(row);
  }
};

const SPLASH_MIN_MS = 700;
const SPLASH_MAX_MS = 10000;
const splashShownAt = Date.now();
let splashDone = false;

const hideSplash = () => {
  if (splashDone) return;
  splashDone = true;
  const splash = el('splash');
  splash.classList.add('hidden');
  setTimeout(() => splash.remove(), 500);
};

// Keep the splash until the server reports something other than "starting",
// but never longer than SPLASH_MAX_MS so a stuck start cannot hide the app.
const updateSplash = (state) => {
  if (splashDone) return;
  if (state.serverStatus === 'starting') {
    el('splash-status').textContent = 'Starting TapBridge...';
    return;
  }
  setTimeout(hideSplash, Math.max(0, SPLASH_MIN_MS - (Date.now() - splashShownAt)));
};
setTimeout(hideSplash, SPLASH_MAX_MS);

/** The phone fills in the start of the address, so the last number is the part to stand out. */
const renderCodeAddress = (ip, port) => {
  const address = el('pair-code-address');
  if (port !== DEFAULT_PORT) {
    address.textContent = `${ip}:${port}`;
    el('pair-code-hint').textContent =
      'On your phone, choose Enter the full address, then type the address and this code.';
    return;
  }
  const split = ip.lastIndexOf('.') + 1;
  const lastNumber = document.createElement('strong');
  lastNumber.textContent = ip.slice(split);
  address.replaceChildren(ip.slice(0, split), lastNumber);
  el('pair-code-hint').textContent = 'On your phone, type the highlighted number and this code.';
};

const setObsStatus = (text, failed) => {
  const status = el('obs-status');
  status.hidden = !text;
  status.classList.toggle('failed', Boolean(failed));
  el('obs-status-text').textContent = text || '';
};

const isFocused = (id) => document.activeElement === el(id);

/** Shows saved values, but never over a field the person is using or has edited. */
const renderObsSettings = (obs, { force = false } = {}) => {
  obsSaved = obs || OBS_DEFAULT_SAVED;
  if (force) {
    obsPortEdited = false;
    obsPasswordEdited = false;
  }
  el('setting-obs-enabled').checked = obsSaved.enabled;
  if (force || (!obsPortEdited && !isFocused('setting-obs-port'))) {
    el('setting-obs-port').value = String(obsSaved.port);
  }
  if (force || (!obsPasswordEdited && !isFocused('setting-obs-password'))) {
    el('setting-obs-password').value = '';
  }
  el('setting-obs-password').placeholder = obsSaved.hasPassword
    ? 'A password is saved'
    : 'No password';
};

const parseObsPort = (text) => {
  const trimmed = text.trim();
  const port = /^\d{1,5}$/.test(trimmed) ? Number(trimmed) : Number.NaN;
  return port >= OBS_MIN_PORT && port <= OBS_MAX_PORT ? port : null;
};

const hasUnsavedObsEdits = () =>
  obsPasswordEdited ||
  el('setting-obs-enabled').checked !== obsSaved.enabled ||
  el('setting-obs-port').value.trim() !== String(obsSaved.port);

/** Saves what is on screen. Resolves to true when OBS settings are saved or nothing changed. */
const saveObsSettings = () => {
  const run = async () => {
    if (!hasUnsavedObsEdits()) {
      obsPortEdited = false;
      return true;
    }
    const sentPortText = el('setting-obs-port').value;
    const port = parseObsPort(sentPortText);
    if (port === null) {
      el('setting-obs-port').value = String(obsSaved.port);
      obsPortEdited = false;
      setObsStatus(`Enter a port from ${OBS_MIN_PORT} to ${OBS_MAX_PORT}.`, true);
      return false;
    }
    const payload = { enabled: el('setting-obs-enabled').checked, port };
    const sentPassword = obsPasswordEdited ? el('setting-obs-password').value : undefined;
    if (sentPassword !== undefined) payload.password = sentPassword;
    let res;
    try {
      res = await window.tapbridge.configureObs(payload);
    } catch {
      res = { ok: false, error: 'TapBridge could not save the OBS settings' };
    }
    if (!res || !res.ok) {
      renderObsSettings(obsSaved, { force: true });
      setObsStatus((res && res.error) || 'TapBridge could not save the OBS settings', true);
      return false;
    }
    // Anything typed while the save was running is kept and saves on its own change event.
    const laterPort = el('setting-obs-port').value;
    const laterPassword = el('setting-obs-password').value;
    const portChanged = laterPort !== sentPortText;
    const passwordChanged = sentPassword !== undefined && laterPassword !== sentPassword;
    renderObsSettings(res.data && res.data.obs, { force: true });
    if (portChanged) {
      el('setting-obs-port').value = laterPort;
      obsPortEdited = true;
    }
    if (passwordChanged) {
      el('setting-obs-password').value = laterPassword;
      obsPasswordEdited = true;
    }
    setObsStatus('');
    el('settings-feedback').textContent = 'OBS settings saved.';
    return true;
  };
  obsQueue = obsQueue.then(run, run);
  return obsQueue;
};

const renderState = (state) => {
  currentState = state;
  updateSplash(state);
  const settings = state.settings;
  const pairing = state.pairing;
  const connectedIds = state.connectedDeviceIds || [];
  const activeDevices = (state.devices || []).filter((d) => !d.revoked);
  const pendingCount = pairing.state === 'pending_approval' ? 1 : 0;

  // Sidebar badges & status
  el('nav-devices-count').textContent = String(activeDevices.length);
  const pendingBadge = el('nav-pending-badge');
  pendingBadge.style.display = pendingCount > 0 ? 'inline-block' : 'none';
  pendingBadge.textContent = String(pendingCount);

  // Activity overview: counts and host summary. Address and fingerprint stay in Security details.
  el('stat-paired').textContent = String(activeDevices.length);
  el('stat-connected').textContent = String(connectedIds.length);
  el('stat-pending').textContent = String(pendingCount);
  el('summary-pc-name').textContent = settings.pcName;
  el('summary-server').textContent =
    state.serverStatus === 'running' ? 'Running' : String(state.serverStatus);
  el('summary-transport').textContent =
    settings.transportMode === 'ws-dev' ? 'Unencrypted (dev mode)' : 'Encrypted · pinned TLS';
  el('summary-online').textContent = `${connectedIds.length} of ${activeDevices.length} paired`;

  const srvPill = el('sidebar-server-pill');
  srvPill.textContent = state.serverStatus;
  srvPill.className = `pill ${state.serverStatus === 'running' ? 'ok' : state.serverStatus === 'error' ? 'danger' : 'warn'}`;

  const trPill = el('sidebar-transport-pill');
  const isDevInsecure = settings.transportMode === 'ws-dev';
  trPill.textContent = 'ws (dev)';
  el('sidebar-transport-row').style.display = isDevInsecure ? 'flex' : 'none';
  el('dev-warning-banner').classList.toggle('visible', isDevInsecure);

  // Status bar
  const statusDot = el('status-dot');
  statusDot.className = `status-dot ${state.serverStatus === 'running' ? 'ok' : state.serverStatus === 'error' ? 'danger' : ''}`;
  el('status-server').textContent =
    state.serverStatus === 'running' ? 'Server running' : `Server ${state.serverStatus}`;
  el('status-phones').textContent =
    `${connectedIds.length} ${connectedIds.length === 1 ? 'phone' : 'phones'} online`;
  const secureEl = el('status-secure');
  secureEl.textContent = isDevInsecure ? 'Unencrypted · dev mode' : 'Secure connection';
  secureEl.classList.toggle('insecure', isDevInsecure);
  const errBanner = el('server-error-banner');
  const errText = el('server-error-text');
  if (state.errorMessage && state.serverStatus !== 'running') {
    errText.textContent = state.errorMessage;
    errBanner.classList.add('visible');
  } else {
    errText.textContent = '';
    errBanner.classList.remove('visible');
  }

  // Activity screen
  renderActivity(state);

  const createSvgIcon = (kind) => {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 40 40');
    svg.setAttribute('class', 'check-svg');

    if (kind === 'paired') {
      const circle = document.createElementNS(svgNS, 'circle');
      circle.setAttribute('cx', '20');
      circle.setAttribute('cy', '20');
      circle.setAttribute('r', '16');
      circle.setAttribute('class', 'check-circle');
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', 'M12.5 20.5L17.5 25.5L28 14.5');
      path.setAttribute('class', 'check-mark');
      svg.appendChild(circle);
      svg.appendChild(path);
      return svg;
    }

    if (kind === 'pending') {
      const rect = document.createElementNS(svgNS, 'rect');
      rect.setAttribute('x', '13');
      rect.setAttribute('y', '6');
      rect.setAttribute('width', '14');
      rect.setAttribute('height', '28');
      rect.setAttribute('rx', '3');
      rect.setAttribute('fill', 'none');
      rect.setAttribute('stroke', '#f6c453');
      rect.setAttribute('stroke-width', '2.2');
      const dot = document.createElementNS(svgNS, 'circle');
      dot.setAttribute('cx', '20');
      dot.setAttribute('cy', '29');
      dot.setAttribute('r', '1.6');
      dot.setAttribute('fill', '#f6c453');
      svg.appendChild(rect);
      svg.appendChild(dot);
      return svg;
    }

    if (kind === 'failed') {
      const p1 = document.createElementNS(svgNS, 'path');
      p1.setAttribute('d', 'M14 14L26 26M26 14L14 26');
      p1.setAttribute('stroke', '#ff6b6b');
      p1.setAttribute('stroke-width', '2.8');
      p1.setAttribute('stroke-linecap', 'round');
      svg.appendChild(p1);
      return svg;
    }

    // idle QR emblem
    const boxes = [
      [8, 8, 9, 9],
      [23, 8, 9, 9],
      [8, 23, 9, 9],
      [23, 23, 4, 4],
      [28, 28, 4, 4]
    ];
    for (const [x, y, w, h] of boxes) {
      const r = document.createElementNS(svgNS, 'rect');
      r.setAttribute('x', String(x));
      r.setAttribute('y', String(y));
      r.setAttribute('width', String(w));
      r.setAttribute('height', String(h));
      r.setAttribute('rx', '1.8');
      r.setAttribute('fill', 'none');
      // currentColor follows the theme, so the emblem stays visible after a theme switch.
      r.setAttribute('stroke', 'currentColor');
      r.setAttribute('stroke-width', '2');
      svg.appendChild(r);
    }
    return svg;
  };

  const renderPairStagePlaceholder = (container, state) => {
    const pairing = state.pairing;
    container.replaceChildren();

    const ring = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'stage-state-title';
    const desc = document.createElement('div');
    desc.className = 'stage-state-desc';

    if (pairing.state === 'paired') {
      ring.className = 'status-anim-ring ok';
      ring.appendChild(createSvgIcon('paired'));
      const latestDevice = (state.devices || []).find((d) => !d.revoked);
      title.textContent = latestDevice
        ? `${latestDevice.name} is Paired`
        : 'Device Paired Successfully';
      desc.textContent =
        'Unique device credentials are saved in OS SecureStore. Future sessions authenticate automatically over challenge-response.';
      const chip = document.createElement('span');
      chip.className = 'stage-state-chip';
      chip.textContent = latestDevice
        ? `Trusted · ${latestDevice.platform.toUpperCase()} · Cred v${latestDevice.credentialVersion}`
        : 'Trusted & Authenticated';
      container.appendChild(ring);
      container.appendChild(title);
      container.appendChild(desc);
      container.appendChild(chip);
      return;
    }

    if (pairing.state === 'pending_approval') {
      ring.className = 'status-anim-ring warn';
      ring.appendChild(createSvgIcon('pending'));
      title.textContent = 'Device Scanned QR Code';
      desc.textContent =
        'Review the incoming device fingerprint and click Approve in the pairing dialog to grant access.';
      container.appendChild(ring);
      container.appendChild(title);
      container.appendChild(desc);
      return;
    }

    if (pairing.state === 'expired' || pairing.state === 'rejected') {
      ring.className = 'status-anim-ring danger';
      ring.appendChild(createSvgIcon('failed'));
      title.textContent =
        pairing.state === 'expired' ? 'Pairing QR Expired' : 'Pairing Request Rejected';
      desc.textContent =
        pairing.state === 'expired'
          ? 'Temporary pairing codes expire for security. Generate a fresh QR code when ready.'
          : 'This pairing request was declined. Generate a new QR code to try again.';
      container.appendChild(ring);
      container.appendChild(title);
      container.appendChild(desc);
      return;
    }

    ring.className = 'status-anim-ring idle';
    ring.appendChild(createSvgIcon('idle'));
    title.textContent = 'Ready to Pair';
    desc.textContent = 'Click Generate QR to create a single-use 2-minute pairing session.';
    container.appendChild(ring);
    container.appendChild(title);
    container.appendChild(desc);
  };

  // Pair screen
  const [label, pillClass] = renderPairingLabel(pairing.state);
  const pPill = el('pair-state-pill');
  pPill.textContent = label;
  pPill.className = pillClass;

  const qrBox = el('pair-qr-box');
  const qrImg = el('pair-qr-img');
  const qrPh = el('pair-qr-placeholder');
  const stageTitle = el('pair-stage-title');
  const stageSubtitle = el('pair-stage-subtitle');
  const viewDevicesBtn = el('btn-view-devices');

  if (
    pairing.state === 'qr_generated' &&
    typeof pairing.qrDataUrl === 'string' &&
    /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(pairing.qrDataUrl)
  ) {
    lastRenderedStageKey = '';
    qrBox.className = 'qr-box';
    qrImg.src = pairing.qrDataUrl;
    qrImg.classList.add('visible');
    qrPh.style.display = 'none';
    el('pair-feedback').textContent = '';
    stageTitle.textContent = 'Pair with TapBridge Mobile';
    stageSubtitle.textContent = 'Scan this temporary QR code using TapBridge Mobile.';
    viewDevicesBtn.style.display = 'none';
  } else {
    qrImg.classList.remove('visible');
    qrImg.removeAttribute('src');
    qrPh.style.display = 'flex';
    const latestDevice = (state.devices || []).find((d) => !d.revoked);
    const stageKey = `${pairing.state}:${pairing.sessionId || ''}:${latestDevice?.deviceId || ''}`;
    if (stageKey !== lastRenderedStageKey) {
      lastRenderedStageKey = stageKey;
      qrBox.className =
        pairing.state === 'paired'
          ? 'qr-box state-panel is-paired'
          : pairing.state === 'pending_approval'
            ? 'qr-box state-panel is-pending'
            : pairing.state === 'expired' || pairing.state === 'rejected'
              ? 'qr-box state-panel is-failed'
              : 'qr-box state-panel';
      renderPairStagePlaceholder(qrPh, state);
    }
    stageTitle.textContent =
      pairing.state === 'paired'
        ? 'Device Connected & Trusted'
        : pairing.state === 'pending_approval'
          ? 'Confirm Device Approval'
          : 'Pair with TapBridge Mobile';
    stageSubtitle.textContent =
      pairing.state === 'paired'
        ? 'Your mobile device can now securely access your TapBridge Launchpad.'
        : 'Temporary single-use QR pairing with explicit PC owner approval.';
    viewDevicesBtn.style.display = pairing.state === 'paired' ? 'inline-flex' : 'none';
  }

  const codeCard = el('pair-code-card');
  const showCode =
    pairing.state === 'qr_generated' &&
    typeof pairing.pairingCode === 'string' &&
    /^[A-Z0-9]{8}$/.test(pairing.pairingCode);
  codeCard.hidden = !showCode;
  el('pair-code').textContent = showCode
    ? `${pairing.pairingCode.slice(0, 4)}-${pairing.pairingCode.slice(4)}`
    : '-';
  // Each new session starts with the QR alone.
  if (!showCode) codeCard.open = false;
  renderCodeAddress((settings.ips && settings.ips[0]) || '127.0.0.1', settings.port);

  el('btn-generate-qr').textContent =
    pairing.state === 'qr_generated'
      ? 'Regenerate QR'
      : pairing.state === 'paired'
        ? 'Pair Another Device'
        : 'Generate QR';
  const pairingActive = pairing.state === 'qr_generated' || pairing.state === 'pending_approval';
  el('btn-cancel-qr').disabled = !pairingActive;
  // Nothing to cancel before a session starts or after it ends, so the button is hidden then.
  el('btn-cancel-qr').style.display = pairingActive ? '' : 'none';
  el('pair-pc-name').textContent = settings.pcName;
  el('pair-endpoint').textContent =
    `${(settings.ips && settings.ips[0]) || '127.0.0.1'}:${settings.port}`;
  el('pair-fingerprint').textContent = settings.certFingerprint;
  updateCountdown();

  // Devices screen
  renderDevices(state);

  // Settings screen
  el('settings-pc-id').textContent = `${settings.pcName} (${settings.pcId})`;
  el('settings-vault-backend').textContent = settings.secretStorageBackend;
  el('settings-cert-fp').textContent = settings.certFingerprint;
  const sBadge = el('settings-transport-badge');
  sBadge.textContent = isDevInsecure ? 'Dev mode: not encrypted' : 'Encrypted';
  sBadge.className = `pill ${isDevInsecure ? 'danger' : 'ok'}`;
  el('setting-pairing-enabled').checked = Boolean(settings.pairingEnabled);
  const actions = settings.systemActions || { media: true, volume: true, power: false };
  el('setting-actions-media').checked = Boolean(actions.media && actions.volume);
  el('setting-actions-power').checked = Boolean(actions.power);
  renderObsSettings(settings.obs);
  el('setting-pairing-ttl').value = String(settings.pairingTtlMs || 120000);
  el('setting-dev-insecure').checked = isDevInsecure;
  el('settings-limits-desc').textContent =
    `Max ${settings.maxConnectionsPerDevice} concurrent sessions/device, ${settings.maxGlobalConnections} global`;

  // Incoming pairing approval dialog
  const approvalModal = el('approval-modal');
  if (pairing.state === 'pending_approval' && pairing.pendingRequest) {
    const req = pairing.pendingRequest;
    el('approve-device-name').textContent = req.deviceName;
    el('approve-device-platform').textContent = req.devicePlatform.toUpperCase();
    el('approve-request-time').textContent = formatTime(req.requestedAt);
    el('approve-device-fp').textContent = req.deviceFingerprint;
    const repairNote = el('approve-repair-note');
    if (req.rePairingStatus === 'revoked') {
      repairNote.style.display = 'block';
      repairNote.textContent =
        'Re-pairing notice: This device fingerprint was previously revoked. Approving restores access with a fresh credential.';
    } else if (req.rePairingStatus === 'active') {
      repairNote.style.display = 'block';
      repairNote.textContent =
        'Re-pairing notice: This device is already paired. Approving issues a fresh credential and updates its entry without creating duplicates.';
    } else {
      repairNote.style.display = 'none';
      repairNote.textContent = '';
    }
    approvalModal.classList.add('visible');
  } else {
    approvalModal.classList.remove('visible');
    approvalBusy = false;
    el('btn-approve-pairing').disabled = false;
    el('btn-reject-pairing').disabled = false;
    el('approve-feedback').textContent = '';
  }
};

// Navigation & Events
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.dataset.view));
});

el('topbar-pair-btn').addEventListener('click', async () => {
  switchView('pair');
  if (!currentState || currentState.pairing.state !== 'qr_generated') {
    await window.tapbridge.startPairing();
  }
});

el('btn-generate-qr').addEventListener('click', async () => {
  el('pair-feedback').textContent = '';
  const res = await window.tapbridge.startPairing();
  if (!res.ok) {
    el('pair-feedback').textContent = res.error || 'Could not start pairing';
  }
});

el('btn-cancel-qr').addEventListener('click', async () => {
  await window.tapbridge.cancelPairing(currentState?.pairing?.sessionId);
});

el('btn-view-devices').addEventListener('click', () => {
  switchView('devices');
});

el('btn-approve-pairing').addEventListener('click', async () => {
  const sid = currentState?.pairing?.pendingRequest?.sessionId;
  if (!sid || approvalBusy) return;
  approvalBusy = true;
  el('btn-approve-pairing').disabled = true;
  el('btn-reject-pairing').disabled = true;
  const res = await window.tapbridge.approvePairing(sid);
  if (!res.ok) {
    el('approve-feedback').textContent = res.error || 'Approval failed';
    approvalBusy = false;
    el('btn-approve-pairing').disabled = false;
    el('btn-reject-pairing').disabled = false;
  }
});

el('btn-reject-pairing').addEventListener('click', async () => {
  const sid = currentState?.pairing?.pendingRequest?.sessionId;
  if (!sid || approvalBusy) return;
  approvalBusy = true;
  el('btn-approve-pairing').disabled = true;
  el('btn-reject-pairing').disabled = true;
  await window.tapbridge.rejectPairing(sid);
});

document.querySelectorAll('[data-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    deviceFilter = btn.dataset.filter;
    document
      .querySelectorAll('[data-filter]')
      .forEach((b) => b.classList.toggle('active', b === btn));
    if (currentState) renderDevices(currentState);
  });
});

document.querySelectorAll('[data-activity-filter]').forEach((btn) => {
  btn.addEventListener('click', () => {
    activityFilter = btn.dataset.activityFilter;
    document
      .querySelectorAll('[data-activity-filter]')
      .forEach((b) => b.classList.toggle('active', b === btn));
    if (currentState) renderActivity(currentState);
  });
});

el('activity-search').addEventListener('input', () => {
  if (currentState) renderActivity(currentState);
});

el('device-search').addEventListener('input', () => {
  if (currentState) renderDevices(currentState);
});

el('btn-cancel-revoke').addEventListener('click', () => {
  pendingRevokeDeviceId = null;
  el('revoke-modal').classList.remove('visible');
});

el('btn-confirm-revoke').addEventListener('click', async () => {
  if (!pendingRevokeDeviceId) return;
  const id = pendingRevokeDeviceId;
  pendingRevokeDeviceId = null;
  el('revoke-modal').classList.remove('visible');
  const res = await window.tapbridge.revokeDevice(id);
  el('devices-feedback').textContent = res.ok
    ? 'Device access revoked.'
    : res.error || 'Revocation failed';
});

el('btn-cancel-delete').addEventListener('click', () => {
  pendingDeleteDeviceId = null;
  el('delete-modal').classList.remove('visible');
});

el('btn-confirm-delete').addEventListener('click', async () => {
  if (!pendingDeleteDeviceId) return;
  const id = pendingDeleteDeviceId;
  pendingDeleteDeviceId = null;
  el('delete-modal').classList.remove('visible');
  const res = await window.tapbridge.deleteDevice(id);
  el('devices-feedback').textContent = res.ok
    ? 'Device permanently deleted.'
    : res.error || 'Deletion failed';
});

el('btn-cancel-rename').addEventListener('click', () => {
  pendingRenameDeviceId = null;
  el('rename-modal').classList.remove('visible');
});

el('btn-save-rename').addEventListener('click', async () => {
  if (!pendingRenameDeviceId) return;
  const id = pendingRenameDeviceId;
  const name = el('rename-device-input').value;
  pendingRenameDeviceId = null;
  el('rename-modal').classList.remove('visible');
  const res = await window.tapbridge.renameDevice(id, name);
  el('devices-feedback').textContent = res.ok ? 'Device renamed.' : res.error || 'Rename failed';
});

el('setting-pairing-enabled').addEventListener('change', async (e) => {
  const res = await window.tapbridge.updateSettings({ pairingEnabled: e.target.checked });
  el('settings-feedback').textContent = res.ok
    ? 'Updated pairing availability.'
    : res.error || 'Update failed';
});

el('setting-actions-media').addEventListener('change', async (e) => {
  const on = e.target.checked;
  const res = await window.tapbridge.updateSettings({ systemActions: { media: on, volume: on } });
  el('settings-feedback').textContent = res.ok
    ? `Media and volume turned ${on ? 'on' : 'off'}.`
    : res.error || 'Update failed';
});

el('setting-actions-power').addEventListener('change', async (e) => {
  const on = e.target.checked;
  const res = await window.tapbridge.updateSettings({ systemActions: { power: on } });
  el('settings-feedback').textContent = res.ok
    ? `Lock and sleep turned ${on ? 'on' : 'off'}.`
    : res.error || 'Update failed';
});

el('setting-obs-enabled').addEventListener('change', () => {
  setObsStatus('');
  void saveObsSettings();
});

el('setting-obs-port').addEventListener('input', () => {
  obsPortEdited = true;
});
el('setting-obs-port').addEventListener('change', () => {
  setObsStatus('');
  void saveObsSettings();
});

el('setting-obs-password').addEventListener('input', () => {
  obsPasswordEdited = true;
});
el('setting-obs-password').addEventListener('change', () => {
  setObsStatus('');
  void saveObsSettings();
});

el('btn-obs-reveal').addEventListener('click', () => {
  const field = el('setting-obs-password');
  const reveal = field.type === 'password';
  field.type = reveal ? 'text' : 'password';
  el('btn-obs-reveal').textContent = reveal ? 'Hide' : 'Show';
});

el('btn-obs-test').addEventListener('click', async () => {
  if (obsTesting) return;
  obsTesting = true;
  const button = el('btn-obs-test');
  button.disabled = true;
  button.textContent = 'Testing…';
  setObsStatus('');
  try {
    // A slow save from a field change that just lost focus has to finish first.
    await obsQueue;
    const saved = await saveObsSettings();
    if (!saved) return;
    let result;
    try {
      result = await window.tapbridge.testObs();
    } catch {
      result = null;
    }
    const ok = Boolean(result && result.ok);
    setObsStatus(
      (result && result.message) || 'TapBridge could not test the connection to OBS',
      !ok
    );
  } finally {
    obsTesting = false;
    button.disabled = false;
    button.textContent = 'Test connection';
  }
});

el('btn-open-logs').addEventListener('click', async () => {
  const res = await window.tapbridge.openLogsFolder();
  el('logs-feedback').textContent = res.ok ? '' : res.error || 'Could not open the logs folder';
});

el('setting-pairing-ttl').addEventListener('change', async (e) => {
  const res = await window.tapbridge.updateSettings({ pairingTtlMs: Number(e.target.value) });
  el('settings-feedback').textContent = res.ok
    ? 'Updated QR expiration.'
    : res.error || 'Update failed';
});

el('setting-dev-insecure').addEventListener('change', async (e) => {
  const res = await window.tapbridge.updateSettings({ insecureDevTransport: e.target.checked });
  el('settings-feedback').textContent = res.ok
    ? 'Restarted server with updated transport mode.'
    : res.error || 'Update failed';
});

el('switch-to-wss-btn').addEventListener('click', async () => {
  await window.tapbridge.updateSettings({ insecureDevTransport: false });
});

setInterval(updateCountdown, 500);

window.tapbridge.onState((state) => {
  renderState(state);
});

window.tapbridge.getState().then((res) => {
  if (res && res.state) {
    renderState(res.state);
  }
});
