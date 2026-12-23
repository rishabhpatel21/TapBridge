import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LOTTIE_MAX_BYTES, lottieModeFor, momentColorFilters } from '../src/services/lottieMoment';

const LOTTIE_DIR = path.join(__dirname, '..', '..', 'assets', 'lottie');
const EXPECTED = [
  'approval-check',
  'empty-no-pc',
  'empty-obs',
  'empty-offline',
  'launch-failure',
  'launch-success',
  'splash-logo'
];

test('the module being missing always shows the plain icon', () => {
  assert.equal(lottieModeFor(false, false), 'fallback');
  assert.equal(lottieModeFor(true, false), 'fallback');
});

test('reduced motion shows the finished frame and otherwise the animation plays', () => {
  assert.equal(lottieModeFor(true, true), 'static');
  assert.equal(lottieModeFor(false, true), 'animated');
});

test('only layers that have a tint get a colour filter', () => {
  assert.deepEqual(momentColorFilters({}), []);
  assert.deepEqual(momentColorFilters({ accent: '#111111', ink: '#eeeeee' }), [
    { keypath: 'accent', color: '#111111' },
    { keypath: 'ink', color: '#eeeeee' }
  ]);
});

test('every planned animation exists and stays small', () => {
  const files = fs
    .readdirSync(LOTTIE_DIR)
    .filter((file: string) => file.endsWith('.json'))
    .map((file: string) => file.replace('.json', ''))
    .sort();
  assert.deepEqual(files, EXPECTED);
  for (const name of files) {
    assert.ok(fs.statSync(path.join(LOTTIE_DIR, `${name}.json`)).size < LOTTIE_MAX_BYTES, name);
  }
});

test('every animation is valid Lottie with themed layers and a positive length', () => {
  const themed = new Set(['accent', 'danger', 'ink']);
  for (const name of EXPECTED) {
    const data = JSON.parse(fs.readFileSync(path.join(LOTTIE_DIR, `${name}.json`), 'utf8'));
    assert.equal(typeof data.v, 'string', name);
    assert.ok(data.fr > 0 && data.op > data.ip, `${name} length`);
    assert.ok(data.w > 0 && data.h > 0, `${name} size`);
    assert.ok(Array.isArray(data.layers) && data.layers.length > 0, `${name} layers`);
    for (const layer of data.layers) {
      assert.ok(themed.has(layer.nm), `${name}: layer ${layer.nm} would not take a theme colour`);
      assert.ok(layer.op >= data.op, `${name}: layer ends before the animation`);
    }
  }
});
