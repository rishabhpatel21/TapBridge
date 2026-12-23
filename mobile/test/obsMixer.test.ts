import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FADER_STEPS,
  MIXER_HOLD_MS,
  MIXER_MIN_DB,
  MIXER_SILENT_DB,
  type MixerHold,
  dbToFader,
  dbToSliderValue,
  faderToDb,
  formatDb,
  isHoldActive,
  isSameLevel,
  shownDb,
  sliderValueToDb,
  stepDb
} from '../src/services/obsMixer';

const near = (actual: number, expected: number, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not near ${expected}`);

test('faderToDb has the ends OBS draws and the lowest value sent', () => {
  assert.equal(faderToDb(1), 0);
  assert.equal(faderToDb(1.5), 0);
  assert.equal(faderToDb(0), -100);
  assert.equal(faderToDb(-0.2), -100);
  assert.equal(faderToDb(Number.NaN), -100);
  near(faderToDb(0.001), -95.7, 0.3);
  assert.ok(faderToDb(0.5) > faderToDb(0.25));
});

test('dbToFader maps silence, unknown and loud levels to the ends', () => {
  assert.equal(dbToFader(null), 0);
  assert.equal(dbToFader(undefined), 0);
  assert.equal(dbToFader(Number.NaN), 0);
  assert.equal(dbToFader(-96), 0);
  assert.equal(dbToFader(-100), 0);
  assert.equal(dbToFader(-500), 0);
  assert.equal(dbToFader(0), 1);
  assert.equal(dbToFader(3.2), 1);
  assert.equal(dbToFader(26), 1);
  near(dbToFader(-95.99), 0, 0.001);
  assert.ok(dbToFader(-20) > 0 && dbToFader(-20) < 1);
});

test('converting a level to the fader and back stays within 0.1 dB', () => {
  for (let db = -95.9; db < 0; db += 0.37) {
    const back = faderToDb(dbToFader(db));
    assert.ok(Math.abs(back - db) <= 0.1, `${db} came back as ${back}`);
  }
  for (const db of [-0.1, -1, -4.5, -6, -12.5, -20, -40, -60, -90]) {
    assert.ok(Math.abs(faderToDb(dbToFader(db)) - db) <= 0.1, String(db));
  }
});

test('the slider value converts both ways within 0.1 dB where the slider is fine enough', () => {
  assert.equal(dbToSliderValue(null), 0);
  assert.equal(dbToSliderValue(0), FADER_STEPS);
  assert.equal(sliderValueToDb(FADER_STEPS), 0);
  assert.equal(sliderValueToDb(0), -100);
  for (const db of [-1, -4.5, -6, -12]) {
    assert.ok(Math.abs(sliderValueToDb(dbToSliderValue(db)) - db) <= 0.1, String(db));
  }
});

test('formatDb writes one decimal, never -0.0, and -inf for silence or unknown', () => {
  assert.equal(formatDb(-4.5), '-4.5 dB');
  assert.equal(formatDb(0), '0.0 dB');
  assert.equal(formatDb(-0), '0.0 dB');
  assert.equal(formatDb(-0.04), '0.0 dB');
  assert.equal(formatDb(0.04), '0.0 dB');
  assert.equal(formatDb(-12), '-12.0 dB');
  assert.equal(formatDb(-95.9), '-95.9 dB');
  assert.equal(formatDb(-96), '-inf dB');
  assert.equal(formatDb(-100), '-inf dB');
  assert.equal(formatDb(Number.NEGATIVE_INFINITY), '-inf dB');
  assert.equal(formatDb(null), '-inf dB');
  assert.equal(formatDb(undefined), '-inf dB');
  assert.equal(formatDb(Number.NaN), '-inf dB');
  assert.equal(formatDb(3.2), '+3.2 dB');
});

test('stepDb moves about 1 dB and stays within what the PC accepts', () => {
  assert.equal(stepDb(-4.5, 1), -3.5);
  assert.equal(stepDb(-4.5, -1), -5.5);
  assert.equal(stepDb(-0.4, 1), 0);
  assert.equal(stepDb(0, 1), 0);
  assert.equal(stepDb(0, -1), -1);
  assert.equal(stepDb(3.2, 1), 0);
  assert.equal(stepDb(3.2, -1), -1);
  assert.equal(stepDb(-96, 1), -95);
  assert.equal(stepDb(-96, -1), -100);
  assert.equal(stepDb(null, 1), -95);
  assert.equal(stepDb(null, -1), -100);
  assert.equal(stepDb(-99.5, 1), -95);
});

test('a sent level stays on screen until the PC shows about that level, or 3 seconds pass', () => {
  const hold: MixerHold = { db: -12, releasedAt: 1_000 };
  assert.equal(isHoldActive(null, 1_000, -3), false);
  assert.equal(isHoldActive(hold, 1_500, -3), true);
  assert.equal(isHoldActive(hold, 1_000 + MIXER_HOLD_MS - 1, -3), true);
  assert.equal(isHoldActive(hold, 1_000 + MIXER_HOLD_MS, -3), false);
  assert.equal(shownDb({ pcDb: -3, hold, now: 1_500 }), -12);
  assert.equal(shownDb({ pcDb: -3, hold, now: 5_000 }), -3);
  assert.equal(shownDb({ pcDb: null, hold: null, now: 0 }), null);
});

test('an answer about the sent level ends the hold, a different level does not', () => {
  const hold: MixerHold = { db: -12, releasedAt: 1_000 };
  assert.equal(isHoldActive(hold, 1_500, -12), false);
  assert.equal(isHoldActive(hold, 1_500, -11.6), false);
  assert.equal(isHoldActive(hold, 1_500, -12.5), false);
  assert.equal(isHoldActive(hold, 1_500, -11.4), true);
  assert.equal(isHoldActive(hold, 1_500, -20), true);
  // The old level that was requested before the release arrives late: still held.
  assert.equal(shownDb({ pcDb: -8, hold, now: 1_500 }), -12);
  assert.equal(shownDb({ pcDb: -11.8, hold, now: 1_500 }), -11.8);
});

test('silence equals silence, and is not a level near zero', () => {
  const silent: MixerHold = { db: MIXER_MIN_DB, releasedAt: 0 };
  assert.equal(isHoldActive(silent, 100, null), false);
  assert.equal(isHoldActive(silent, 100, MIXER_SILENT_DB), false);
  assert.equal(isHoldActive(silent, 100, -100), false);
  assert.equal(isHoldActive(silent, 100, -40), true);
  const loud: MixerHold = { db: -6, releasedAt: 0 };
  assert.equal(isHoldActive(loud, 100, null), true);
  assert.equal(isHoldActive(loud, 100, undefined), true);
  assert.equal(isSameLevel(-96, -97), true);
  assert.equal(isSameLevel(-95, -96), false);
});
