import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import os from 'os';
import fs from 'fs';
import { parseClientMessage } from '../src/protocol';
import { isWindowsEnabled, validateSystemActionsConfig } from '../src/systemActions';
import {
  describeSystemActionsChange,
  loadOwnerSettings,
  parseOwnerSettings,
  parseSystemActionsUpdate,
  saveOwnerSettings
} from '../src/ownerSettings';

const SCREEN = 'scr:0123456789abcdef';
const launch = (place?: unknown) => ({
  type: 'launch',
  payload: { id: 'a', kind: 'app', ...(place === undefined ? {} : { place }) }
});

test('a launch with a valid place keeps exactly screenId and layout', () => {
  for (const layout of ['keep', 'full', 'left', 'right']) {
    const result = parseClientMessage(launch({ screenId: SCREEN, layout }));
    assert.equal(result.ok, true);
    if (result.ok && result.message.type === 'launch') {
      assert.deepEqual(result.message.payload.place, { screenId: SCREEN, layout });
    }
  }
});

test('a launch without place has no place key', () => {
  const result = parseClientMessage(launch());
  assert.equal(result.ok, true);
  if (result.ok && result.message.type === 'launch') {
    assert.equal('place' in result.message.payload, false);
  }
});

test('broken place payloads reject the whole launch', () => {
  const bad: unknown[] = [
    null,
    'left',
    [],
    {},
    { screenId: SCREEN },
    { layout: 'left' },
    { screenId: SCREEN, layout: 'middle' },
    { screenId: SCREEN, layout: 'LEFT' },
    { screenId: 'scr:0123456789abcde', layout: 'left' },
    { screenId: 'scr:0123456789abcdeg', layout: 'left' },
    { screenId: 'scr:0123456789ABCDEF', layout: 'left' },
    { screenId: 'scr:0123456789abcdef0', layout: 'left' },
    { screenId: 'x' + SCREEN, layout: 'left' },
    { screenId: 5, layout: 'left' },
    { screenId: SCREEN, layout: 'left', extra: true },
    { screenId: SCREEN, layout: 'left', exe: 'C:\\x.exe' }
  ];
  for (const place of bad) {
    assert.equal(parseClientMessage(launch(place)).ok, false, JSON.stringify(place));
  }
});

test('the Move windows group is off by default, validated, saved and named', () => {
  assert.equal(isWindowsEnabled(undefined), false);
  assert.equal(isWindowsEnabled({ windows: false }), false);
  assert.equal(isWindowsEnabled({ windows: true }), true);
  validateSystemActionsConfig({ windows: true });
  assert.throws(() => validateSystemActionsConfig({ windows: 1 }), /boolean systemActions.windows/);
  assert.deepEqual(parseSystemActionsUpdate({ windows: true }), {
    ok: true,
    update: { windows: true }
  });
  assert.deepEqual(parseOwnerSettings('{"systemActions":{"windows":"yes"}}').systemActions, {});
  assert.equal(describeSystemActionsChange({ windows: true }), 'Move windows turned on');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tbw-')), 'settings.json');
  saveOwnerSettings(file, { systemActions: { windows: true } });
  assert.deepEqual(loadOwnerSettings(file).systemActions, { windows: true });
});
