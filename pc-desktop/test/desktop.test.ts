import test from 'node:test';
import assert from 'node:assert/strict';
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
import {
  HIDDEN_LAUNCH_FLAG,
  canConfigureLoginItem,
  isHiddenLaunch,
  shouldHideOnClose,
  shouldQuitWhenAllWindowsClosed,
  trayTooltip
} from '../src/backgroundMode';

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
  const active = await enrichStateWithQr(sampleState('qr_generated', 'tapbridge://pair?v=2&sid=123'));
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
  assert.equal(validateSessionId('0123456789abcdef0123456789abcdef'), '0123456789abcdef0123456789abcdef');
  assert.throws(() => validateSessionId('../etc/passwd'));
  assert.equal(clampPairingTtlMs(1000), 30_000);
  assert.equal(clampPairingTtlMs(9999999), 600_000);
  assert.throws(() => clampPairingTtlMs('abc'));
  assert.equal(isSafeQrDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeQrDataUrl('javascript:alert(1)'), false);
});

test('shouldHideOnClose hides to the tray only while a tray exists and the user has not chosen Quit', () => {
  assert.equal(shouldHideOnClose({ isQuitting: false, hasTray: true }), true);
  assert.equal(shouldHideOnClose({ isQuitting: true, hasTray: true }), false);
  assert.equal(shouldHideOnClose({ isQuitting: false, hasTray: false }), false);
});

test('shouldQuitWhenAllWindowsClosed only quits off macOS when there is no tray to restore from', () => {
  assert.equal(shouldQuitWhenAllWindowsClosed({ platform: 'win32', hasTray: false }), true);
  assert.equal(shouldQuitWhenAllWindowsClosed({ platform: 'linux', hasTray: false }), true);
  assert.equal(shouldQuitWhenAllWindowsClosed({ platform: 'win32', hasTray: true }), false);
  assert.equal(shouldQuitWhenAllWindowsClosed({ platform: 'darwin', hasTray: false }), false);
});

test('canConfigureLoginItem is limited to packaged Windows and macOS builds', () => {
  assert.equal(canConfigureLoginItem({ platform: 'win32', isPackaged: true }), true);
  assert.equal(canConfigureLoginItem({ platform: 'darwin', isPackaged: true }), true);
  assert.equal(canConfigureLoginItem({ platform: 'linux', isPackaged: true }), false);
  assert.equal(canConfigureLoginItem({ platform: 'win32', isPackaged: false }), false);
});

test('isHiddenLaunch detects the flag and trayTooltip reflects server status', () => {
  assert.equal(isHiddenLaunch(['TapBridge.exe', HIDDEN_LAUNCH_FLAG]), true);
  assert.equal(isHiddenLaunch(['TapBridge.exe']), false);
  assert.equal(trayTooltip('running'), 'TapBridge - server running');
  assert.equal(trayTooltip('error'), 'TapBridge - server error');
  assert.equal(trayTooltip(undefined), 'TapBridge - server starting');
});
