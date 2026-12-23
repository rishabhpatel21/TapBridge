import type { Screen } from '../types/ws';

/**
 * Where each app of a scene opens. Tiles and scenes are shared by every PC, but a screen id
 * belongs to one PC, so the choices are kept per PC. Pure helpers only, free of React Native.
 */
export const PLACEMENT_LAYOUTS = ['keep', 'full', 'left', 'right'] as const;
export type PlacementLayout = (typeof PLACEMENT_LAYOUTS)[number];

/** number, width and height are what the screen looked like the last time the PC listed it. */
export type ScenePlacement = {
  screenId: string;
  layout: PlacementLayout;
  number: number;
  width: number;
  height: number;
};

export type PcPlacements = Record<string, ScenePlacement>;
export type ScenePlacements = Record<string, PcPlacements>;

export const MAX_PLACEMENT_PCS = 10;
export const MAX_PLACEMENT_KEY_LENGTH = 128;
export const MAX_PLACEMENT_NUMBER = 8;
export const MAX_PLACEMENT_SIZE = 100_000;
const SCREEN_ID_RE = /^scr:[0-9a-f]{16}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isWhole = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

const isKey = (key: string): boolean =>
  key.length > 0 && key.length <= MAX_PLACEMENT_KEY_LENGTH && !FORBIDDEN_KEYS.has(key);

export const isPlacementLayout = (value: unknown): value is PlacementLayout =>
  typeof value === 'string' && (PLACEMENT_LAYOUTS as readonly string[]).includes(value);

/** One placement, or null when anything is off. Unknown keys are dropped. */
export const parsePlacement = (value: unknown): ScenePlacement | null => {
  if (!isRecord(value)) return null;
  const { screenId, layout, number, width, height } = value;
  if (typeof screenId !== 'string' || !SCREEN_ID_RE.test(screenId)) return null;
  if (!isPlacementLayout(layout)) return null;
  if (!isWhole(number, 1, MAX_PLACEMENT_NUMBER)) return null;
  if (!isWhole(width, 1, MAX_PLACEMENT_SIZE) || !isWhole(height, 1, MAX_PLACEMENT_SIZE)) {
    return null;
  }
  return { screenId, layout, number, width, height };
};

/**
 * Cleans saved placements one by one, so a bad one never costs the others. Only tiles in
 * `itemIds` keep a placement. Returns undefined when nothing is left.
 */
export const parsePlacements = (
  value: unknown,
  itemIds: readonly string[]
): ScenePlacements | undefined => {
  if (!isRecord(value)) return undefined;
  const allowed = new Set(itemIds);
  const result: ScenePlacements = Object.create(null) as ScenePlacements;
  let pcs = 0;
  for (const [pcId, tiles] of Object.entries(value)) {
    if (!isKey(pcId) || !isRecord(tiles)) continue;
    if (pcs >= MAX_PLACEMENT_PCS) break;
    const kept: PcPlacements = Object.create(null) as PcPlacements;
    for (const [tileId, entry] of Object.entries(tiles)) {
      if (!isKey(tileId) || !allowed.has(tileId)) continue;
      const placement = parsePlacement(entry);
      if (placement) kept[tileId] = placement;
    }
    if (Object.keys(kept).length === 0) continue;
    result[pcId] = { ...kept };
    pcs += 1;
  }
  return pcs > 0 ? { ...result } : undefined;
};

/** The same placements without the tiles that are not in `itemIds`. */
export const prunePlacements = (
  placements: ScenePlacements | undefined,
  itemIds: readonly string[]
): ScenePlacements | undefined => (placements ? parsePlacements(placements, itemIds) : undefined);

export const placementFor = (
  placements: ScenePlacements | undefined,
  pcId: string | null,
  tileId: string
): ScenePlacement | undefined =>
  pcId && placements && Object.prototype.hasOwnProperty.call(placements, pcId)
    ? placements[pcId][tileId]
    : undefined;

/** Sets (or with null removes) one tile's placement for one PC, leaving all others as they are. */
export const withPlacement = (
  placements: ScenePlacements | undefined,
  pcId: string,
  tileId: string,
  placement: ScenePlacement | null
): ScenePlacements | undefined => {
  if (!isKey(pcId) || !isKey(tileId)) return placements;
  const next: ScenePlacements = { ...(placements ?? {}) };
  const tiles: PcPlacements = { ...(next[pcId] ?? {}) };
  if (placement) tiles[tileId] = placement;
  else delete tiles[tileId];
  if (Object.keys(tiles).length > 0) next[pcId] = tiles;
  else delete next[pcId];
  return Object.keys(next).length > 0 ? next : undefined;
};

/**
 * Updates the remembered number and size of known screens from the PC's list. Returns the very
 * same object when nothing changed, so nothing gets saved for nothing.
 */
export const refreshPlacements = (
  placements: ScenePlacements | undefined,
  pcId: string,
  screens: readonly Screen[]
): ScenePlacements | undefined => {
  if (!placements || screens.length === 0 || !placements[pcId]) return placements;
  const byId = new Map(screens.map((screen) => [screen.id, screen]));
  let changed = false;
  const tiles: PcPlacements = {};
  for (const [tileId, placement] of Object.entries(placements[pcId])) {
    const screen = byId.get(placement.screenId);
    if (
      screen &&
      (screen.number !== placement.number ||
        screen.width !== placement.width ||
        screen.height !== placement.height)
    ) {
      changed = true;
      tiles[tileId] = {
        ...placement,
        number: screen.number,
        width: screen.width,
        height: screen.height
      };
    } else {
      tiles[tileId] = placement;
    }
  }
  return changed ? { ...placements, [pcId]: tiles } : placements;
};

export type MissingScreen = {
  id: string;
  /** The number to show: the remembered one, or the next free one when a screen has it now. */
  number: number;
  width: number;
  height: number;
};

type SceneLike = { placements?: ScenePlacements };

/** Screens some scene of this PC uses that the PC no longer lists. No list means none missing. */
export const missingScreens = (
  scenes: readonly SceneLike[],
  pcId: string | null,
  connected: readonly Screen[] | null
): MissingScreen[] => {
  if (!pcId || !connected || connected.length === 0) return [];
  const known = new Set(connected.map((screen) => screen.id));
  const taken = new Set(connected.map((screen) => screen.number));
  const found = new Map<string, ScenePlacement>();
  for (const scene of scenes) {
    const tiles = scene.placements?.[pcId];
    if (!tiles) continue;
    for (const placement of Object.values(tiles)) {
      if (!known.has(placement.screenId) && !found.has(placement.screenId)) {
        found.set(placement.screenId, placement);
      }
    }
  }
  const ordered = [...found.values()].sort((a, b) => a.number - b.number);
  return ordered.map((placement) => {
    let number = placement.number;
    while (taken.has(number)) number += 1;
    taken.add(number);
    return { id: placement.screenId, number, width: placement.width, height: placement.height };
  });
};

/** The number shown for a screen id: a connected screen's own, or the missing one's. */
export const screenNumberOf = (
  screenId: string,
  connected: readonly Screen[] | null,
  missing: readonly MissingScreen[],
  remembered?: number
): number | null => {
  const screen = connected?.find((candidate) => candidate.id === screenId);
  if (screen) return screen.number;
  const gone = missing.find((candidate) => candidate.id === screenId);
  if (gone) return gone.number;
  return remembered ?? null;
};

export const layoutLabel = (layout: PlacementLayout): string =>
  layout === 'keep'
    ? 'Keep size'
    : layout === 'full'
      ? 'Full'
      : layout === 'left'
        ? 'Left half'
        : 'Right half';

// ------------------------------------------------------------------------------ protocol

export type PlaceResultCode =
  'moving_off' | 'no_window' | 'fullscreen' | 'screen_missing' | 'blocked' | 'failed';

export type PlaceResultInfo = {
  id: string;
  ok: boolean;
  code?: PlaceResultCode;
  message: string;
};

const PLACE_CODES: readonly string[] = [
  'moving_off',
  'no_window',
  'fullscreen',
  'screen_missing',
  'blocked',
  'failed'
];
export const MAX_PLACE_MESSAGE_LENGTH = 200;
const MAX_PLACE_ID_LENGTH = 128;

/** Reads a place.result strictly. Anything unexpected gives null. */
export const parsePlaceResult = (value: unknown): PlaceResultInfo | null => {
  if (!isRecord(value)) return null;
  const { id, ok, code, message } = value;
  if (typeof id !== 'string' || id.length === 0 || id.length > MAX_PLACE_ID_LENGTH) return null;
  if (typeof ok !== 'boolean' || typeof message !== 'string') return null;
  if (code !== undefined && (typeof code !== 'string' || !PLACE_CODES.includes(code))) return null;
  return {
    id,
    ok,
    ...(code !== undefined ? { code: code as PlaceResultCode } : {}),
    message: message.slice(0, MAX_PLACE_MESSAGE_LENGTH)
  };
};

/** What the PC said it can do with windows. Placing is offered only when `move` is present. */
type MoveManage = { move?: boolean } | null;

export const canOfferPlacing = (manage: MoveManage): boolean => typeof manage?.move === 'boolean';

/** The `place` of a scene launch, or undefined: only for the active PC, only when offered. */
export const launchPlace = (
  placements: ScenePlacements | undefined,
  pcId: string | null,
  tileId: string,
  manage: MoveManage
): { screenId: string; layout: PlacementLayout } | undefined => {
  if (!canOfferPlacing(manage)) return undefined;
  const placement = placementFor(placements, pcId, tileId);
  return placement ? { screenId: placement.screenId, layout: placement.layout } : undefined;
};

// ------------------------------------------------------------------------------ notices

/** How long after the last launch place results are still added to the notice. */
export const PLACE_RESULT_WINDOW_MS = 15_000;

export type PlaceRunEntry = {
  name: string;
  /** The number of the screen the app was set to when that screen was not connected. */
  missingNumber: number | null;
};

export type PlaceRun = {
  /** Apps still waiting for a result, by launch id. */
  waiting: ReadonlyMap<string, PlaceRunEntry>;
  /** Results that need a word, in the order they came. */
  missing: PlaceRunEntry[];
  off: boolean;
  fullScreen: PlaceRunEntry[];
  failed: PlaceRunEntry[];
};

export const startPlaceRun = (entries: ReadonlyMap<string, PlaceRunEntry>): PlaceRun => ({
  waiting: new Map(entries),
  missing: [],
  off: false,
  fullScreen: [],
  failed: []
});

/** Takes a result into the run. Results of other launches, or a second one, are ignored. */
export const acceptPlaceResult = (run: PlaceRun, result: PlaceResultInfo): PlaceRun | null => {
  const entry = run.waiting.get(result.id);
  if (!entry) return null;
  const waiting = new Map(run.waiting);
  waiting.delete(result.id);
  const next: PlaceRun = { ...run, waiting };
  if (result.code === 'moving_off') return { ...next, off: true };
  if (result.code === 'fullscreen') return { ...next, fullScreen: [...run.fullScreen, entry] };
  if (result.code === 'screen_missing') return { ...next, missing: [...run.missing, entry] };
  if (!result.ok) return { ...next, failed: [...run.failed, entry] };
  return next;
};

/** 'Discord', or 'Discord and 2 more'. */
export const nameList = (entries: readonly PlaceRunEntry[]): string =>
  entries.length <= 1
    ? (entries[0]?.name ?? '')
    : `${entries[0].name} and ${entries.length - 1} more`;

const numbersText = (numbers: number[]): string =>
  numbers.length === 1
    ? `Screen ${numbers[0]} isn't connected`
    : `Screens ${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]} aren't connected`;

/** The sentence parts a run adds to the notice, in the order: missing, off, full screen, failed. */
export const placeNoticeParts = (run: PlaceRun, mainNumber: number): string[] => {
  const parts: string[] = [];
  if (run.missing.length > 0) {
    const numbers = [
      ...new Set(run.missing.flatMap((entry) => (entry.missingNumber ? [entry.missingNumber] : [])))
    ].sort((a, b) => a - b);
    const opened = `${nameList(run.missing)} opened on Screen ${mainNumber}`;
    parts.push(numbers.length > 0 ? `${numbersText(numbers)}, ${opened}` : opened);
  }
  if (run.off) parts.push('Moving windows is off on your PC');
  if (run.fullScreen.length > 0) {
    parts.push(
      run.fullScreen.length === 1
        ? `${run.fullScreen[0].name} is full screen and was left where it is`
        : `${nameList(run.fullScreen)} are full screen and were left where they are`
    );
  }
  if (run.failed.length > 0) parts.push(`Couldn't move ${nameList(run.failed)}`);
  return parts;
};

/** The scene notice with what the PC said about the moves added after it, as one line. */
export const placeNotice = (base: string, run: PlaceRun, mainNumber: number): string => {
  const parts = placeNoticeParts(run, mainNumber);
  return parts.length > 0 ? `${base}. ${parts.join('. ')}` : base;
};

/** Whether place results may still be added: within the window, and not after a new run. */
export const placeResultsOpen = (lastLaunchAt: number, now: number): boolean =>
  now - lastLaunchAt <= PLACE_RESULT_WINDOW_MS;

// ------------------------------------------------------------------------- picker and strip

export const PICKER_SUBTITLE = 'The number on each app in the strip is its screen.';
export const PICKER_NOTE =
  'TapBridge moves the window after the app opens. Full-screen games are left where they are.';
export const PICKER_NOTE_SHORT = 'Full-screen games stay where they are.';
export const PICKER_MOVE_OFF_NOTE =
  'Moving windows is off. Turn on Move windows in TapBridge on your PC.';
export const PICKER_FILL_LABEL = 'HOW IT FILLS THE SCREEN';
export const NOT_FOUND_TEXT = 'Not found';
export const HINT_PICK = 'Tap to pick\na screen';
export const HINT_DRAG = 'Drag to\nreorder';
export const MAP_CAPTION_MAX_CHARS = 10;

export const pickerTitle = (name: string): string => `${name} opens on`;

/** The strip's hint: how to pick a screen until one app has a screen, then how to reorder. */
export const stripHint = (canPlace: boolean, anyChosen: boolean): string =>
  canPlace && !anyChosen ? HINT_PICK : HINT_DRAG;

export const stripLabel = (
  name: string,
  index: number,
  count: number,
  screenNumber: number | null
): string =>
  `${name}, step ${index + 1} of ${count}${screenNumber ? `, opens on Screen ${screenNumber}` : ''}`;

export const screenButtonLabel = (screen: Screen): string =>
  `Screen ${screen.number}, ${screen.width} \u00d7 ${screen.height}${screen.main ? ', main screen' : ''}`;

/** The caption under a screen's number: MAIN, else the first other app set to it, else nothing. */
export const mapCaption = (
  screen: Pick<Screen, 'main'>,
  otherNames: readonly string[],
  maxChars: number = MAP_CAPTION_MAX_CHARS
): string => {
  if (screen.main) return 'MAIN';
  const first = otherNames[0];
  if (!first) return '';
  return (first.length > maxChars ? `${first.slice(0, maxChars - 1)}\u2026` : first).toUpperCase();
};

/** Where a picker starts: the app's own choice, or the main screen with its size kept. */
export const pickerStart = (
  current: ScenePlacement | undefined,
  screens: readonly Screen[]
): { screenId: string; layout: PlacementLayout } | null => {
  if (current) return { screenId: current.screenId, layout: current.layout };
  const main = screens.find((screen) => screen.main) ?? screens[0];
  return main ? { screenId: main.id, layout: 'keep' } : null;
};

/** The placement to save for a choice, with the screen's number and size as they are now. */
export const buildPlacement = (
  screenId: string,
  layout: PlacementLayout,
  connected: readonly Screen[],
  missing: readonly MissingScreen[]
): ScenePlacement | null => {
  const screen = connected.find((candidate) => candidate.id === screenId);
  const gone = missing.find((candidate) => candidate.id === screenId);
  const source = screen ?? gone;
  if (!source) return null;
  return parsePlacement({
    screenId,
    layout,
    number: Math.min(source.number, MAX_PLACEMENT_NUMBER),
    width: screen ? screen.width : (gone as MissingScreen).width,
    height: screen ? screen.height : (gone as MissingScreen).height
  });
};

/** The names of the other apps of this scene set to each screen, in strip order. */
export const otherAppsByScreen = (
  placements: ScenePlacements | undefined,
  pcId: string | null,
  order: readonly { id: string; name: string }[],
  exceptId: string
): Map<string, string[]> => {
  const result = new Map<string, string[]>();
  for (const item of order) {
    if (item.id === exceptId) continue;
    const placement = placementFor(placements, pcId, item.id);
    if (!placement) continue;
    result.set(placement.screenId, [...(result.get(placement.screenId) ?? []), item.name]);
  }
  return result;
};

// ---------------------------------------------------------------------- missing screens

export const missingSubtitle = (connected: number, total: number): string =>
  `${connected} of ${total} screens connected`;

/** The notice for screens that are chosen in a scene but not connected. */
export const missingNotice = (
  missing: readonly MissingScreen[],
  appNamesByScreen: ReadonlyMap<string, readonly string[]>,
  mainNumber: number
): { title: string; text: string } | null => {
  if (missing.length === 0) return null;
  if (missing.length === 1) {
    const names = appNamesByScreen.get(missing[0].id) ?? [];
    const who = nameList(names.map((name) => ({ name, missingNumber: null })));
    return {
      title: `Screen ${missing[0].number} isn't connected`,
      text: who
        ? `${who} will open on Screen ${mainNumber} until it is back.`
        : `Its apps will open on Screen ${mainNumber} until it is back.`
    };
  }
  const numbers = missing.map((entry) => entry.number).sort((a, b) => a - b);
  return {
    title: numbersText(numbers),
    text: `Their apps will open on Screen ${mainNumber} until they are back.`
  };
};

export const missingRowTitle = (missing: MissingScreen): string => `Screen ${missing.number}`;
export const missingRowDetail = (missing: Pick<MissingScreen, 'width' | 'height'>): string =>
  `Not connected \u00b7 last seen ${missing.width} \u00d7 ${missing.height}`;

/** Names of the apps (in any scene of this PC) set to each missing screen, without repeats. */
export const appNamesOnMissing = (
  scenes: readonly SceneLike[],
  pcId: string | null,
  missing: readonly MissingScreen[],
  nameOf: (tileId: string) => string | undefined
): Map<string, string[]> => {
  const result = new Map<string, string[]>();
  if (!pcId) return result;
  const ids = new Set(missing.map((entry) => entry.id));
  for (const scene of scenes) {
    for (const [tileId, placement] of Object.entries(scene.placements?.[pcId] ?? {})) {
      if (!ids.has(placement.screenId)) continue;
      const name = nameOf(tileId);
      if (!name) continue;
      const names = result.get(placement.screenId) ?? [];
      if (!names.includes(name)) result.set(placement.screenId, [...names, name]);
    }
  }
  return result;
};

/** The apps of a scene run that were sent with a `place`, ready for `startPlaceRun`. */
export const placeRunEntries = (
  placements: ScenePlacements | undefined,
  pcId: string | null,
  order: readonly { id: string; name: string }[],
  manage: MoveManage,
  screens: readonly Screen[],
  missing: readonly MissingScreen[]
): Map<string, PlaceRunEntry> => {
  const entries = new Map<string, PlaceRunEntry>();
  for (const item of order) {
    if (!launchPlace(placements, pcId, item.id, manage)) continue;
    const placement = placementFor(placements, pcId, item.id) as ScenePlacement;
    const connected = screens.some((screen) => screen.id === placement.screenId);
    entries.set(item.id, {
      name: item.name,
      missingNumber: connected
        ? null
        : screenNumberOf(placement.screenId, screens, missing, placement.number)
    });
  }
  return entries;
};

// ------------------------------------------------------------------------------ map texts

/** Smallest screen box (in px) that still has room for a caption under the number. */
export const MIN_BOX_HEIGHT_FOR_CAPTION_PX = 38;
export const MIN_BOX_WIDTH_NOT_FOUND_PX = 46;
export const MIN_BOX_WIDTH_CAPTION_PX = 34;

/** Whether the small text under a screen's number fits; otherwise it is left away. */
export const captionFits = (
  kind: 'notFound' | 'caption',
  boxWidth: number,
  boxHeight: number
): boolean =>
  boxHeight >= MIN_BOX_HEIGHT_FOR_CAPTION_PX &&
  boxWidth >= (kind === 'notFound' ? MIN_BOX_WIDTH_NOT_FOUND_PX : MIN_BOX_WIDTH_CAPTION_PX);

/** The two-line hint's width in the strip. */
export const STRIP_HINT_WIDTH_PX = 68;

const PICKER_LANDSCAPE_FIXED_PX = 212;
export const PICKER_MAP_MIN_PX = 60;
export const PICKER_MAP_PORTRAIT_PX = 160;
export const PICKER_MAP_LANDSCAPE_PX = 120;
/** Tablets have the room for a bigger map: the sheet is 640 wide and the dialog is tall. */
export const PICKER_MAP_TABLET_PORTRAIT_PX = 240;
export const PICKER_MAP_TABLET_LANDSCAPE_PX = 200;

/**
 * The map gets what is left of the dialog after the header, label, chips and buttons, so a short
 * landscape window needs no scrolling; never less than 60 and never more than the design's height.
 * Tablets get a taller design height in both orientations.
 */
export const pickerMapHeight = (
  landscape: boolean,
  dialogHeight: number,
  tablet: boolean = false
): number => {
  if (!landscape) return tablet ? PICKER_MAP_TABLET_PORTRAIT_PX : PICKER_MAP_PORTRAIT_PX;
  const design = tablet ? PICKER_MAP_TABLET_LANDSCAPE_PX : PICKER_MAP_LANDSCAPE_PX;
  const room = Number.isFinite(dialogHeight) ? dialogHeight - PICKER_LANDSCAPE_FIXED_PX : design;
  return Math.max(PICKER_MAP_MIN_PX, Math.min(design, room));
};
