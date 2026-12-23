/**
 * The audio mixer's maths. OBS draws its faders on a logarithmic scale, so a slider that moved
 * linearly in dB would feel wrong: most of the useful range sits in the top third of the travel.
 * These functions use the same curve as OBS's own fader.
 */
export const MIXER_MIN_DB = -100;
export const MIXER_MAX_DB = 0;
/** At or below this level OBS draws the fader at the very bottom and calls it "-inf". */
export const MIXER_SILENT_DB = -96;
/** The slider reports positions from 0 to this, which is finer than whole percent. */
export const FADER_STEPS = 1_000;
/** How long a sent level is shown while waiting for the PC to confirm it. */
export const MIXER_HOLD_MS = 3_000;

const OBS_FADER_RANGE_DB = 96;
const OBS_FADER_LOG_BASE = 102 / 6;
const OBS_FADER_LOG_OFFSET = 6;
const OBS_FADER_LOG_LOW = 2.0086001717619175;
const OBS_FADER_LOG_HIGH = -0.77815125038364363;
const ONE_DB = 1;

/** Slider position (0 to 1) to a level in dB, the lowest value being the quietest one sent. */
export const faderToDb = (position: number): number => {
  if (!(position > 0)) return MIXER_MIN_DB;
  if (position >= 1) return MIXER_MAX_DB;
  return (
    -(OBS_FADER_RANGE_DB + OBS_FADER_LOG_OFFSET) * Math.pow(OBS_FADER_LOG_BASE, -position) +
    OBS_FADER_LOG_OFFSET
  );
};

/** A level in dB to a slider position (0 to 1). Null, silence and anything louder are the ends. */
export const dbToFader = (db: number | null | undefined): number => {
  if (typeof db !== 'number' || Number.isNaN(db) || db <= MIXER_SILENT_DB) return 0;
  if (db >= MIXER_MAX_DB) return 1;
  return (
    (-Math.log10(-db + OBS_FADER_LOG_OFFSET) + OBS_FADER_LOG_LOW) /
    (OBS_FADER_LOG_HIGH + OBS_FADER_LOG_LOW)
  );
};

/** "-4.5 dB", "0.0 dB" (never "-0.0"), and "-inf dB" for silence or an unknown level. */
export const formatDb = (db: number | null | undefined): string => {
  if (typeof db !== 'number' || Number.isNaN(db) || db <= MIXER_SILENT_DB) return '-inf dB';
  const text = db.toFixed(1);
  if (text === '-0.0' || text === '0.0') return '0.0 dB';
  return db > 0 ? `+${text} dB` : `${text} dB`;
};

/** The slider's own 0 to FADER_STEPS position for a level. */
export const dbToSliderValue = (db: number | null | undefined): number =>
  Math.round(dbToFader(db) * FADER_STEPS);

export const sliderValueToDb = (value: number): number => faderToDb(value / FADER_STEPS);

/**
 * One step of about 1 dB for a screen reader, from a level that may be silent or louder than 0.
 * The result stays within what the PC accepts.
 */
export const stepDb = (db: number | null | undefined, direction: 1 | -1): number => {
  const base =
    typeof db === 'number' && !Number.isNaN(db) ? Math.min(db, MIXER_MAX_DB) : MIXER_MIN_DB;
  if (base <= MIXER_SILENT_DB) return direction > 0 ? MIXER_SILENT_DB + ONE_DB : MIXER_MIN_DB;
  const next = Math.round((base + direction * ONE_DB) * 10) / 10;
  return Math.min(MIXER_MAX_DB, Math.max(MIXER_MIN_DB, next));
};

/** How close the PC's level must be to the sent one to count as its answer. */
export const MIXER_HOLD_TOLERANCE_DB = 0.5;

const isSilent = (db: number | null | undefined): boolean =>
  typeof db !== 'number' || Number.isNaN(db) || db <= MIXER_SILENT_DB;

/** Two levels are the same when both are silent, or both are audible and within 0.5 dB. */
export const isSameLevel = (
  a: number | null | undefined,
  b: number | null | undefined
): boolean => {
  if (isSilent(a) || isSilent(b)) return isSilent(a) && isSilent(b);
  return Math.abs((a as number) - (b as number)) <= MIXER_HOLD_TOLERANCE_DB;
};

/** A level the phone sent, kept on screen until the PC shows about that level or time runs out. */
export type MixerHold = {
  db: number;
  releasedAt: number;
};

/**
 * An answer that was requested before the release can arrive after it and show the old level.
 * Only an answer about the sent level ends the hold early; a different level does not.
 */
export const isHoldActive = (
  hold: MixerHold | null,
  now: number,
  pcDb: number | null | undefined
): boolean => hold !== null && now - hold.releasedAt < MIXER_HOLD_MS && !isSameLevel(hold.db, pcDb);

/**
 * The level to draw while no finger is on the slider: the one just sent while it is held, the
 * PC's own otherwise. (While a finger is on it the slider draws its own position.)
 */
export const shownDb = (input: {
  pcDb: number | null | undefined;
  hold: MixerHold | null;
  now: number;
}): number | null | undefined =>
  isHoldActive(input.hold, input.now, input.pcDb) && input.hold ? input.hold.db : input.pcDb;

export const OBS_MIXER_EMPTY_TEXT = 'OBS has no audio sources right now.';
export const OBS_MIXER_SUBTITLE = 'Sets what your stream and recording hear.';
