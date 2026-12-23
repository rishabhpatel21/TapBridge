"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OBS_MIXER_SUBTITLE = exports.OBS_MIXER_EMPTY_TEXT = exports.shownDb = exports.isHoldActive = exports.isSameLevel = exports.MIXER_HOLD_TOLERANCE_DB = exports.stepDb = exports.sliderValueToDb = exports.dbToSliderValue = exports.formatDb = exports.dbToFader = exports.faderToDb = exports.MIXER_HOLD_MS = exports.FADER_STEPS = exports.MIXER_SILENT_DB = exports.MIXER_MAX_DB = exports.MIXER_MIN_DB = void 0;
/**
 * The audio mixer's maths. OBS draws its faders on a logarithmic scale, so a slider that moved
 * linearly in dB would feel wrong: most of the useful range sits in the top third of the travel.
 * These functions use the same curve as OBS's own fader.
 */
exports.MIXER_MIN_DB = -100;
exports.MIXER_MAX_DB = 0;
/** At or below this level OBS draws the fader at the very bottom and calls it "-inf". */
exports.MIXER_SILENT_DB = -96;
/** The slider reports positions from 0 to this, which is finer than whole percent. */
exports.FADER_STEPS = 1_000;
/** How long a sent level is shown while waiting for the PC to confirm it. */
exports.MIXER_HOLD_MS = 3_000;
const OBS_FADER_RANGE_DB = 96;
const OBS_FADER_LOG_BASE = 102 / 6;
const OBS_FADER_LOG_OFFSET = 6;
const OBS_FADER_LOG_LOW = 2.0086001717619175;
const OBS_FADER_LOG_HIGH = -0.77815125038364363;
const ONE_DB = 1;
/** Slider position (0 to 1) to a level in dB, the lowest value being the quietest one sent. */
const faderToDb = (position) => {
    if (!(position > 0))
        return exports.MIXER_MIN_DB;
    if (position >= 1)
        return exports.MIXER_MAX_DB;
    return (-(OBS_FADER_RANGE_DB + OBS_FADER_LOG_OFFSET) * Math.pow(OBS_FADER_LOG_BASE, -position) +
        OBS_FADER_LOG_OFFSET);
};
exports.faderToDb = faderToDb;
/** A level in dB to a slider position (0 to 1). Null, silence and anything louder are the ends. */
const dbToFader = (db) => {
    if (typeof db !== 'number' || Number.isNaN(db) || db <= exports.MIXER_SILENT_DB)
        return 0;
    if (db >= exports.MIXER_MAX_DB)
        return 1;
    return ((-Math.log10(-db + OBS_FADER_LOG_OFFSET) + OBS_FADER_LOG_LOW) /
        (OBS_FADER_LOG_HIGH + OBS_FADER_LOG_LOW));
};
exports.dbToFader = dbToFader;
/** "-4.5 dB", "0.0 dB" (never "-0.0"), and "-inf dB" for silence or an unknown level. */
const formatDb = (db) => {
    if (typeof db !== 'number' || Number.isNaN(db) || db <= exports.MIXER_SILENT_DB)
        return '-inf dB';
    const text = db.toFixed(1);
    if (text === '-0.0' || text === '0.0')
        return '0.0 dB';
    return db > 0 ? `+${text} dB` : `${text} dB`;
};
exports.formatDb = formatDb;
/** The slider's own 0 to FADER_STEPS position for a level. */
const dbToSliderValue = (db) => Math.round((0, exports.dbToFader)(db) * exports.FADER_STEPS);
exports.dbToSliderValue = dbToSliderValue;
const sliderValueToDb = (value) => (0, exports.faderToDb)(value / exports.FADER_STEPS);
exports.sliderValueToDb = sliderValueToDb;
/**
 * One step of about 1 dB for a screen reader, from a level that may be silent or louder than 0.
 * The result stays within what the PC accepts.
 */
const stepDb = (db, direction) => {
    const base = typeof db === 'number' && !Number.isNaN(db) ? Math.min(db, exports.MIXER_MAX_DB) : exports.MIXER_MIN_DB;
    if (base <= exports.MIXER_SILENT_DB)
        return direction > 0 ? exports.MIXER_SILENT_DB + ONE_DB : exports.MIXER_MIN_DB;
    const next = Math.round((base + direction * ONE_DB) * 10) / 10;
    return Math.min(exports.MIXER_MAX_DB, Math.max(exports.MIXER_MIN_DB, next));
};
exports.stepDb = stepDb;
/** How close the PC's level must be to the sent one to count as its answer. */
exports.MIXER_HOLD_TOLERANCE_DB = 0.5;
const isSilent = (db) => typeof db !== 'number' || Number.isNaN(db) || db <= exports.MIXER_SILENT_DB;
/** Two levels are the same when both are silent, or both are audible and within 0.5 dB. */
const isSameLevel = (a, b) => {
    if (isSilent(a) || isSilent(b))
        return isSilent(a) && isSilent(b);
    return Math.abs(a - b) <= exports.MIXER_HOLD_TOLERANCE_DB;
};
exports.isSameLevel = isSameLevel;
/**
 * An answer that was requested before the release can arrive after it and show the old level.
 * Only an answer about the sent level ends the hold early; a different level does not.
 */
const isHoldActive = (hold, now, pcDb) => hold !== null && now - hold.releasedAt < exports.MIXER_HOLD_MS && !(0, exports.isSameLevel)(hold.db, pcDb);
exports.isHoldActive = isHoldActive;
/**
 * The level to draw while no finger is on the slider: the one just sent while it is held, the
 * PC's own otherwise. (While a finger is on it the slider draws its own position.)
 */
const shownDb = (input) => (0, exports.isHoldActive)(input.hold, input.now, input.pcDb) && input.hold ? input.hold.db : input.pcDb;
exports.shownDb = shownDb;
exports.OBS_MIXER_EMPTY_TEXT = 'OBS has no audio sources right now.';
exports.OBS_MIXER_SUBTITLE = 'Sets what your stream and recording hear.';
