"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const obsMixer_1 = require("../src/services/obsMixer");
const near = (actual, expected, tolerance = 1e-9) => strict_1.default.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not near ${expected}`);
(0, node_test_1.default)('faderToDb has the ends OBS draws and the lowest value sent', () => {
    strict_1.default.equal((0, obsMixer_1.faderToDb)(1), 0);
    strict_1.default.equal((0, obsMixer_1.faderToDb)(1.5), 0);
    strict_1.default.equal((0, obsMixer_1.faderToDb)(0), -100);
    strict_1.default.equal((0, obsMixer_1.faderToDb)(-0.2), -100);
    strict_1.default.equal((0, obsMixer_1.faderToDb)(Number.NaN), -100);
    near((0, obsMixer_1.faderToDb)(0.001), -95.7, 0.3);
    strict_1.default.ok((0, obsMixer_1.faderToDb)(0.5) > (0, obsMixer_1.faderToDb)(0.25));
});
(0, node_test_1.default)('dbToFader maps silence, unknown and loud levels to the ends', () => {
    strict_1.default.equal((0, obsMixer_1.dbToFader)(null), 0);
    strict_1.default.equal((0, obsMixer_1.dbToFader)(undefined), 0);
    strict_1.default.equal((0, obsMixer_1.dbToFader)(Number.NaN), 0);
    strict_1.default.equal((0, obsMixer_1.dbToFader)(-96), 0);
    strict_1.default.equal((0, obsMixer_1.dbToFader)(-100), 0);
    strict_1.default.equal((0, obsMixer_1.dbToFader)(-500), 0);
    strict_1.default.equal((0, obsMixer_1.dbToFader)(0), 1);
    strict_1.default.equal((0, obsMixer_1.dbToFader)(3.2), 1);
    strict_1.default.equal((0, obsMixer_1.dbToFader)(26), 1);
    near((0, obsMixer_1.dbToFader)(-95.99), 0, 0.001);
    strict_1.default.ok((0, obsMixer_1.dbToFader)(-20) > 0 && (0, obsMixer_1.dbToFader)(-20) < 1);
});
(0, node_test_1.default)('converting a level to the fader and back stays within 0.1 dB', () => {
    for (let db = -95.9; db < 0; db += 0.37) {
        const back = (0, obsMixer_1.faderToDb)((0, obsMixer_1.dbToFader)(db));
        strict_1.default.ok(Math.abs(back - db) <= 0.1, `${db} came back as ${back}`);
    }
    for (const db of [-0.1, -1, -4.5, -6, -12.5, -20, -40, -60, -90]) {
        strict_1.default.ok(Math.abs((0, obsMixer_1.faderToDb)((0, obsMixer_1.dbToFader)(db)) - db) <= 0.1, String(db));
    }
});
(0, node_test_1.default)('the slider value converts both ways within 0.1 dB where the slider is fine enough', () => {
    strict_1.default.equal((0, obsMixer_1.dbToSliderValue)(null), 0);
    strict_1.default.equal((0, obsMixer_1.dbToSliderValue)(0), obsMixer_1.FADER_STEPS);
    strict_1.default.equal((0, obsMixer_1.sliderValueToDb)(obsMixer_1.FADER_STEPS), 0);
    strict_1.default.equal((0, obsMixer_1.sliderValueToDb)(0), -100);
    for (const db of [-1, -4.5, -6, -12]) {
        strict_1.default.ok(Math.abs((0, obsMixer_1.sliderValueToDb)((0, obsMixer_1.dbToSliderValue)(db)) - db) <= 0.1, String(db));
    }
});
(0, node_test_1.default)('formatDb writes one decimal, never -0.0, and -inf for silence or unknown', () => {
    strict_1.default.equal((0, obsMixer_1.formatDb)(-4.5), '-4.5 dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(0), '0.0 dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(-0), '0.0 dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(-0.04), '0.0 dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(0.04), '0.0 dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(-12), '-12.0 dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(-95.9), '-95.9 dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(-96), '-inf dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(-100), '-inf dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(Number.NEGATIVE_INFINITY), '-inf dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(null), '-inf dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(undefined), '-inf dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(Number.NaN), '-inf dB');
    strict_1.default.equal((0, obsMixer_1.formatDb)(3.2), '+3.2 dB');
});
(0, node_test_1.default)('stepDb moves about 1 dB and stays within what the PC accepts', () => {
    strict_1.default.equal((0, obsMixer_1.stepDb)(-4.5, 1), -3.5);
    strict_1.default.equal((0, obsMixer_1.stepDb)(-4.5, -1), -5.5);
    strict_1.default.equal((0, obsMixer_1.stepDb)(-0.4, 1), 0);
    strict_1.default.equal((0, obsMixer_1.stepDb)(0, 1), 0);
    strict_1.default.equal((0, obsMixer_1.stepDb)(0, -1), -1);
    strict_1.default.equal((0, obsMixer_1.stepDb)(3.2, 1), 0);
    strict_1.default.equal((0, obsMixer_1.stepDb)(3.2, -1), -1);
    strict_1.default.equal((0, obsMixer_1.stepDb)(-96, 1), -95);
    strict_1.default.equal((0, obsMixer_1.stepDb)(-96, -1), -100);
    strict_1.default.equal((0, obsMixer_1.stepDb)(null, 1), -95);
    strict_1.default.equal((0, obsMixer_1.stepDb)(null, -1), -100);
    strict_1.default.equal((0, obsMixer_1.stepDb)(-99.5, 1), -95);
});
(0, node_test_1.default)('a sent level stays on screen until the PC shows about that level, or 3 seconds pass', () => {
    const hold = { db: -12, releasedAt: 1_000 };
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(null, 1_000, -3), false);
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(hold, 1_500, -3), true);
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(hold, 1_000 + obsMixer_1.MIXER_HOLD_MS - 1, -3), true);
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(hold, 1_000 + obsMixer_1.MIXER_HOLD_MS, -3), false);
    strict_1.default.equal((0, obsMixer_1.shownDb)({ pcDb: -3, hold, now: 1_500 }), -12);
    strict_1.default.equal((0, obsMixer_1.shownDb)({ pcDb: -3, hold, now: 5_000 }), -3);
    strict_1.default.equal((0, obsMixer_1.shownDb)({ pcDb: null, hold: null, now: 0 }), null);
});
(0, node_test_1.default)('an answer about the sent level ends the hold, a different level does not', () => {
    const hold = { db: -12, releasedAt: 1_000 };
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(hold, 1_500, -12), false);
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(hold, 1_500, -11.6), false);
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(hold, 1_500, -12.5), false);
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(hold, 1_500, -11.4), true);
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(hold, 1_500, -20), true);
    // The old level that was requested before the release arrives late: still held.
    strict_1.default.equal((0, obsMixer_1.shownDb)({ pcDb: -8, hold, now: 1_500 }), -12);
    strict_1.default.equal((0, obsMixer_1.shownDb)({ pcDb: -11.8, hold, now: 1_500 }), -11.8);
});
(0, node_test_1.default)('silence equals silence, and is not a level near zero', () => {
    const silent = { db: obsMixer_1.MIXER_MIN_DB, releasedAt: 0 };
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(silent, 100, null), false);
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(silent, 100, obsMixer_1.MIXER_SILENT_DB), false);
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(silent, 100, -100), false);
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(silent, 100, -40), true);
    const loud = { db: -6, releasedAt: 0 };
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(loud, 100, null), true);
    strict_1.default.equal((0, obsMixer_1.isHoldActive)(loud, 100, undefined), true);
    strict_1.default.equal((0, obsMixer_1.isSameLevel)(-96, -97), true);
    strict_1.default.equal((0, obsMixer_1.isSameLevel)(-95, -96), false);
});
