import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DesktopStatePayload,
  PairingActionGuard,
  clampPairingTtlMs,
  enrichStateWithQr,
  isSafeQrDataUrl,
  validateDeviceId,
  validateDeviceRenameInput,
  validateSessionId
} from '../src/desktopBridge';
import { HIDDEN_LAUNCH_FLAG, canConfigureLoginItem, isHiddenLaunch } from '../src/backgroundMode';

const sampleState = (state: string, qrPayload?: string): DesktopStatePayload => ({
  serverStatus: 'running',
  pairing: { state, qrPayload },
  devices: [],
  connectedDeviceIds: [],
  activity: [],
  settings: {
    pcId: 'pc_1234',
    pcName: 'TestPC',
    certFingerprint: 'AA:BB:CC',
    spkiPin: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    pinFormat: 'spki-sha256',
    transportMode: 'wss',
    pairingEnabled: true,
    pairingTtlMs: 120000,
    maxConnectionsPerDevice: 3,
    maxGlobalConnections: 24,
    secretStorageBackend: 'electron-safeStorage',
    port: 5050,
    ips: ['10.0.0.2']
  }
});

test('enrichStateWithQr renders QR only for active qr_generated sessions and clears expired/completed QR', async () => {
  const active = await enrichStateWithQr(
    sampleState('qr_generated', 'tapbridge://pair?v=2&sid=123')
  );
  assert.ok(active.pairing.qrDataUrl?.startsWith('data:image/png;base64,'));

  const expired = await enrichStateWithQr(sampleState('expired', 'tapbridge://pair?v=2&sid=123'));
  assert.equal(expired.pairing.qrDataUrl, undefined);
});

test('PairingActionGuard prevents duplicate concurrent approve/reject actions', async () => {
  const guard = new PairingActionGuard();
  let calls = 0;
  let release!: () => void;
  const p1 = guard.runOnce('sess_1', async () => {
    calls += 1;
    await new Promise<void>((r) => {
      release = r;
    });
    return 'ok';
  });

  await assert.rejects(
    guard.runOnce('sess_1', async () => {
      calls += 1;
      return 'dup';
    }),
    /already in progress/
  );
  release();
  assert.equal(await p1, 'ok');
  assert.equal(calls, 1);
});

test('validateDeviceRenameInput rejects invalid device IDs and empty/control-char names', () => {
  assert.throws(() => validateDeviceRenameInput('bad-id', 'Phone'), /Invalid device ID/);
  assert.throws(() => validateDeviceRenameInput('dev_0123456789abcdef', '   '), /1 and 80/);
  assert.deepEqual(validateDeviceRenameInput('dev_0123456789abcdef', '  Pixel\n9  '), {
    deviceId: 'dev_0123456789abcdef',
    name: 'Pixel9'
  });
});

test('AUD-04: desktopBridge strictly validates IDs, TTLs, and QR data URIs', () => {
  assert.equal(validateDeviceId(' dev_0123456789abcdef '), 'dev_0123456789abcdef');
  assert.throws(() => validateDeviceId('dev_short'));
  assert.equal(
    validateSessionId('0123456789abcdef0123456789abcdef'),
    '0123456789abcdef0123456789abcdef'
  );
  assert.throws(() => validateSessionId('../etc/passwd'));
  assert.equal(clampPairingTtlMs(1000), 30_000);
  assert.equal(clampPairingTtlMs(9999999), 600_000);
  assert.throws(() => clampPairingTtlMs('abc'));
  assert.equal(isSafeQrDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeQrDataUrl('javascript:alert(1)'), false);
});

test('canConfigureLoginItem is limited to packaged Windows and macOS builds', () => {
  assert.equal(canConfigureLoginItem({ platform: 'win32', isPackaged: true }), true);
  assert.equal(canConfigureLoginItem({ platform: 'darwin', isPackaged: true }), true);
  assert.equal(canConfigureLoginItem({ platform: 'linux', isPackaged: true }), false);
  assert.equal(canConfigureLoginItem({ platform: 'win32', isPackaged: false }), false);
});

test('isHiddenLaunch detects the sign-in startup flag', () => {
  assert.equal(isHiddenLaunch(['TapBridge.exe', HIDDEN_LAUNCH_FLAG]), true);
  assert.equal(isHiddenLaunch(['TapBridge.exe']), false);
});

test('validators reject non-string input before it reaches the server', () => {
  assert.throws(() => validateDeviceId(undefined));
  assert.throws(() => validateDeviceId({ toString: () => 'dev_0123456789abcdef' }));
  assert.throws(() => validateSessionId(null));
  assert.throws(() => validateSessionId(42));
  assert.throws(
    () => validateDeviceRenameInput('dev_0123456789abcdef', 'x'.repeat(81)),
    /1 and 80/
  );
});

test('clampPairingTtlMs leaves an omitted TTL unset and rejects non-numeric values', () => {
  assert.equal(clampPairingTtlMs(undefined), undefined);
  assert.throws(() => clampPairingTtlMs(Number.NaN));
  assert.throws(() => clampPairingTtlMs({}));
});

test('enrichStateWithQr drops the QR image when generation fails', async () => {
  const state = sampleState('qr_generated', 'tapbridge://pair?v=3&sid=123');
  const result = await enrichStateWithQr(state, async () => {
    throw new Error('qr failed');
  });
  assert.equal(result.pairing.qrDataUrl, undefined);
  assert.equal(result.pairing.state, 'qr_generated');
});

test('PairingActionGuard allows a retry after the previous action failed', async () => {
  const guard = new PairingActionGuard();
  await assert.rejects(
    guard.runOnce('0123456789abcdef0123456789abcdef', async () => {
      throw new Error('boom');
    }),
    /boom/
  );
  const retry = await guard.runOnce('0123456789abcdef0123456789abcdef', async () => 'ok');
  assert.equal(retry, 'ok');
});

test('renderer keeps address and fingerprint inside collapsed Security details', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const detailsBlocks = html.match(/<details class="security-details">[\s\S]*?<\/details>/g) ?? [];
  const inDetails = detailsBlocks.join('\n');
  for (const id of ['pair-endpoint', 'pair-fingerprint', 'settings-cert-fp']) {
    assert.ok(inDetails.includes(`id="${id}"`), `${id} must be inside Security details`);
    assert.equal(html.split(`id="${id}"`).length, 2, `${id} appears once`);
  }
  assert.equal(html.includes('id="status-endpoint"'), false);
  assert.equal(/<details class="security-details" open/.test(html), false);
});

test('tray media helpers pick one player and never show both play and pause', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const media = require('../src/renderer/trayMedia.js');
  const players = media.cleanPlayers([
    { id: 'a', app: 'Spotify', title: 'Song', artist: 'Band', state: 'paused' },
    { id: 'a', app: 'Duplicate' },
    { id: 'b', app: 'Chrome', state: 'playing', title: '', artist: '' },
    null,
    { id: '', app: 'Empty' },
    { id: 'c', state: 'strange' }
  ]);
  assert.deepEqual(
    players.map((p: { id: string }) => p.id),
    ['a', 'b', 'c']
  );
  assert.equal(players[2].app, 'Player');
  assert.equal(players[2].state, 'unknown');
  assert.equal(media.cleanPlayers('nope').length, 0);

  assert.equal(media.currentPlayer(players, 'a').id, 'a');
  assert.equal(media.currentPlayer(players, undefined).id, 'b');
  assert.equal(media.currentPlayer(players, 'gone').id, 'b');
  assert.equal(media.currentPlayer([], null), null);

  assert.equal(media.playPauseGlyph(null), '\u25b6');
  assert.equal(media.playPauseGlyph(players[0]), '\u25b6');
  assert.equal(media.playPauseGlyph(players[1]), '\u23f8');
  assert.equal(media.describeTrack(players[0]), 'Song \u00b7 Band');
  assert.equal(media.describeTrack(players[1]), '');
});

test('renderer shows the pairing code only in its own card and never the fingerprint', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  const card = html.match(/<details class="code-card"[\s\S]*?<\/details>/)?.[0] ?? '';
  assert.ok(card.includes('id="pair-code"'));
  assert.equal(card.includes('pair-fingerprint'), false);
  // The QR is the main way to pair, so the code starts collapsed and closes with its session.
  assert.equal(/<details class="code-card"[^>]*\sopen/.test(html), false);
  assert.ok(js.includes('if (!showCode) codeCard.open = false'));
  // Line endings differ between platforms, so match any whitespace.
  assert.ok(
    /pairing\.state === 'qr_generated' &&\s+typeof pairing\.pairingCode === 'string'/.test(js)
  );
  assert.ok(js.includes('/^[A-Z0-9]{8}$/.test(pairing.pairingCode)'));
});

test('activity overview shows counts and a host summary without the address or fingerprint', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  const overview =
    html.match(/<section class="view" id="view-overview">[\s\S]*?<!-- Pair New Device -->/)?.[0] ??
    '';
  for (const id of ['stat-paired', 'stat-connected', 'stat-pending', 'summary-pc-name']) {
    assert.ok(overview.includes(`id="${id}"`), `${id} is in the overview`);
    assert.ok(js.includes(`el('${id}')`), `${id} is filled by the renderer`);
  }
  assert.equal(/pair-endpoint|pair-fingerprint|settings-cert-fp/.test(overview), false);
});

test('primary button keeps its colours on hover and the idle QR emblem follows the theme', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'renderer.js'), 'utf8');
  assert.ok(
    /\.btn\.primary:hover:not\(:disabled\)\s*\{[^}]*background: var\(--accent\)/.test(html)
  );
  assert.ok(/\.status-anim-ring\.idle\s*\{\s*color: var\(--accent\)/.test(html));
  assert.ok(js.includes("r.setAttribute('stroke', 'currentColor')"));
});

test('dialogs use a plain shadow and a readable warning box in the light theme', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
  assert.match(
    html,
    /:root\[data-theme='light'\] \.modal \{\s*box-shadow:\s*0 24px 60px rgba\(8, 8, 8/
  );
  assert.match(html, /:root\[data-theme='light'\] \.warning-box \{[^}]*color: #6b3a00/);
  assert.match(html, /\.modal \.feedback:empty \{\s*display: none/);
});

test('paired panel, checkboxes, dropdown and tray icons follow the soft UI theme', () => {
  const dir = path.join(__dirname, '..', 'src', 'renderer');
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const tray = fs.readFileSync(path.join(dir, 'tray.html'), 'utf8');
  const trayJs = fs.readFileSync(path.join(dir, 'tray.js'), 'utf8');
  const js = fs.readFileSync(path.join(dir, 'renderer.js'), 'utf8');
  // The paired card no longer uses the fixed dark navy gradient.
  assert.match(html, /\.qr-box\.state-panel\.is-paired,\s*\.qr-box\.state-panel\.is-pending/);
  assert.match(html, /input\[type='checkbox'\] \{\s*appearance: none/);
  assert.match(
    html,
    /<script src="\.\/neuSelect\.js"><\/script>\s*<script src="\.\/renderer\.js">/
  );
  assert.match(js, /btn-cancel-qr'\)\.style\.display = pairingActive/);
  // Tray transport buttons are SVG, not emoji characters.
  assert.doesNotMatch(tray, /&#9198;|&#9197;|&#9654;/);
  assert.match(tray, /id="tray-prev"[^>]*>\s*<svg/);
  assert.match(trayJs, /setPlayPauseIcon\(playPause, glyph === '\\u23f8'\)/);
  assert.ok(fs.existsSync(path.join(dir, 'neuSelect.js')));
});

test('Settings has a Move windows row right after Close apps, off by default and wired to settings', () => {
  const root = path.join(__dirname, '..', 'src', 'renderer');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'renderer.js'), 'utf8');
  const close = html.indexOf('Close apps');
  const move = html.indexOf('Move windows');
  const obs = html.indexOf('OBS Studio');
  assert.ok(close > 0 && move > close && move < obs, 'Move windows follows Close apps');
  assert.match(
    html,
    /Lets a paired phone move windows to another screen and open scene apps on a\s+chosen screen\. Off until you turn it on\./
  );
  assert.match(html, /<input type="checkbox" id="setting-actions-windows" \/>/);
  assert.match(js, /el\('setting-actions-windows'\)\.checked = Boolean\(actions\.windows\)/);
  assert.match(js, /systemActions: \{ windows: on \}/);
});

test('Settings has a Close apps row under Lock and sleep, off by default and wired to settings', () => {
  const root = path.join(__dirname, '..', 'src', 'renderer');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'renderer.js'), 'utf8');
  const lock = html.indexOf('Lock and sleep');
  const close = html.indexOf('Close apps');
  assert.ok(lock > 0 && close > lock, 'Close apps comes after Lock and sleep');
  assert.match(
    html,
    /Lets a paired phone close or force close apps that are open on this PC\. Off\s+until\s+you\s+turn\s+it\s+on\./
  );
  assert.match(html, /<input type="checkbox" id="setting-actions-apps" \/>/);
  assert.match(js, /el\('setting-actions-apps'\)\.checked = Boolean\(actions\.apps\)/);
  assert.match(js, /systemActions: \{ apps: on \}/);
});
