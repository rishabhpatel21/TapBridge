import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createTapBridgeServer } from '../src/index';
import {
  OWNER_SETTINGS_FILE_NAME,
  describeSystemActionsChange,
  loadOwnerSettings,
  mergeSystemActions,
  parseOwnerSettings,
  parseSystemActionsUpdate,
  saveOwnerSettings
} from '../src/ownerSettings';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tapbridge-owner-'));

test('parseOwnerSettings keeps only boolean group flags', () => {
  const parsed = parseOwnerSettings(
    JSON.stringify({ systemActions: { media: false, power: true, volume: 'yes', extra: true } })
  );
  assert.deepEqual(parsed.systemActions, { media: false, power: true });
});

test('parseOwnerSettings returns nothing for malformed input', () => {
  assert.deepEqual(parseOwnerSettings('not json'), {});
  assert.deepEqual(parseOwnerSettings('[1,2]'), {});
  assert.deepEqual(parseOwnerSettings('{"systemActions":5}'), { systemActions: undefined });
});

test('loadOwnerSettings tolerates a missing or oversized file', () => {
  const dir = tmpDir();
  const file = path.join(dir, OWNER_SETTINGS_FILE_NAME);
  assert.deepEqual(loadOwnerSettings(file), {});
  fs.writeFileSync(file, 'x'.repeat(64 * 1024));
  assert.deepEqual(loadOwnerSettings(file), {});
});

test('saveOwnerSettings round-trips', () => {
  const file = path.join(tmpDir(), OWNER_SETTINGS_FILE_NAME);
  saveOwnerSettings(file, { systemActions: { power: true } });
  assert.deepEqual(loadOwnerSettings(file).systemActions, { power: true });
});

test('owner choices override config one group at a time', () => {
  assert.deepEqual(mergeSystemActions({ media: false, power: false }, { power: true }), {
    media: false,
    power: true
  });
});

test('parseSystemActionsUpdate rejects unknown keys and non-booleans', () => {
  assert.deepEqual(parseSystemActionsUpdate({ power: true }), {
    ok: true,
    update: { power: true }
  });
  assert.equal(parseSystemActionsUpdate({ shell: true }).ok, false);
  assert.equal(parseSystemActionsUpdate({ power: 'true' }).ok, false);
  assert.equal(parseSystemActionsUpdate(null).ok, false);
  assert.equal(parseSystemActionsUpdate([true]).ok, false);
});

test('describeSystemActionsChange names each changed group', () => {
  assert.equal(describeSystemActionsChange({ power: true }), 'Lock and sleep turned on');
  assert.equal(
    describeSystemActionsChange({ media: false, volume: true }),
    'Media controls turned off, Volume controls turned on'
  );
});

const startServer = (dataDir: string) =>
  createTapBridgeServer({
    config: { port: 0, insecureDevTransport: true, launchers: [] },
    host: '127.0.0.1',
    port: 0,
    dataDir,
    masterKeyProvider: { name: 'test', loadOrCreateMasterKey: () => Buffer.alloc(32, 7) },
    disableAutoRefresh: true,
    quiet: true,
    discoverAppsFn: async () => []
  });

test('settings.update turns lock and sleep on, persists it and survives a restart', async () => {
  const dir = tmpDir();
  const server = startServer(dir);
  const before = server.handleControlRequest({ requestId: '1', action: 'state.get' });
  assert.equal(
    (before.data as { settings: { systemActions: { power: boolean } } }).settings.systemActions
      .power,
    false
  );

  const res = server.handleControlRequest({
    requestId: '2',
    action: 'settings.update',
    settings: { systemActions: { power: true } }
  });
  assert.equal(res.ok, true);
  assert.equal((res.data as { systemActions: { power: boolean } }).systemActions.power, true);
  assert.deepEqual(loadOwnerSettings(path.join(dir, OWNER_SETTINGS_FILE_NAME)).systemActions, {
    power: true
  });
  await server.close();

  const again = startServer(dir);
  const state = again.handleControlRequest({ requestId: '3', action: 'state.get' });
  assert.equal(
    (state.data as { settings: { systemActions: { power: boolean } } }).settings.systemActions
      .power,
    true
  );
  await again.close();
});

test('settings.update rejects an invalid systemActions payload without changing anything', async () => {
  const dir = tmpDir();
  const server = startServer(dir);
  const res = server.handleControlRequest({
    requestId: '1',
    action: 'settings.update',
    settings: { systemActions: { power: 'yes' } as never }
  });
  assert.equal(res.ok, false);
  assert.equal(fs.existsSync(path.join(dir, OWNER_SETTINGS_FILE_NAME)), false);
  await server.close();
});

test('the Close apps group is saved, loaded and ignored when not a boolean', () => {
  const file = path.join(tmpDir(), OWNER_SETTINGS_FILE_NAME);
  saveOwnerSettings(file, { systemActions: { apps: true } });
  assert.deepEqual(loadOwnerSettings(file).systemActions, { apps: true });
  assert.deepEqual(parseOwnerSettings('{"systemActions":{"apps":"yes"}}').systemActions, {});
  assert.deepEqual(parseSystemActionsUpdate({ apps: true }), { ok: true, update: { apps: true } });
  assert.equal(parseSystemActionsUpdate({ apps: 1 }).ok, false);
  assert.equal(describeSystemActionsChange({ apps: true }), 'Close apps turned on');
});

test('Close apps defaults to off, can be turned on and survives a restart', async () => {
  type Snapshot = { settings: { systemActions: { apps: boolean } } };
  const dir = tmpDir();
  const server = startServer(dir);
  const before = server.handleControlRequest({ requestId: '1', action: 'state.get' });
  assert.equal((before.data as Snapshot).settings.systemActions.apps, false);
  const res = server.handleControlRequest({
    requestId: '2',
    action: 'settings.update',
    settings: { systemActions: { apps: true } }
  });
  assert.equal((res.data as { systemActions: { apps: boolean } }).systemActions.apps, true);
  await server.close();
  const again = startServer(dir);
  const state = again.handleControlRequest({ requestId: '3', action: 'state.get' });
  assert.equal((state.data as Snapshot).settings.systemActions.apps, true);
  await again.close();
});
