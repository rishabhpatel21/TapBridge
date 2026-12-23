"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MIN_BOX_HEIGHT_FOR_CAPTION_PX = exports.placeRunEntries = exports.appNamesOnMissing = exports.missingRowDetail = exports.missingRowTitle = exports.missingNotice = exports.missingSubtitle = exports.otherAppsByScreen = exports.buildPlacement = exports.pickerStart = exports.mapCaption = exports.screenButtonLabel = exports.stripLabel = exports.stripHint = exports.pickerTitle = exports.MAP_CAPTION_MAX_CHARS = exports.HINT_DRAG = exports.HINT_PICK = exports.NOT_FOUND_TEXT = exports.PICKER_FILL_LABEL = exports.PICKER_MOVE_OFF_NOTE = exports.PICKER_NOTE_SHORT = exports.PICKER_NOTE = exports.PICKER_SUBTITLE = exports.placeResultsOpen = exports.placeNotice = exports.placeNoticeParts = exports.nameList = exports.acceptPlaceResult = exports.startPlaceRun = exports.PLACE_RESULT_WINDOW_MS = exports.launchPlace = exports.canOfferPlacing = exports.parsePlaceResult = exports.MAX_PLACE_MESSAGE_LENGTH = exports.layoutLabel = exports.screenNumberOf = exports.missingScreens = exports.refreshPlacements = exports.withPlacement = exports.placementFor = exports.prunePlacements = exports.parsePlacements = exports.parsePlacement = exports.isPlacementLayout = exports.MAX_PLACEMENT_SIZE = exports.MAX_PLACEMENT_NUMBER = exports.MAX_PLACEMENT_KEY_LENGTH = exports.MAX_PLACEMENT_PCS = exports.PLACEMENT_LAYOUTS = void 0;
exports.pickerMapHeight = exports.PICKER_MAP_TABLET_LANDSCAPE_PX = exports.PICKER_MAP_TABLET_PORTRAIT_PX = exports.PICKER_MAP_LANDSCAPE_PX = exports.PICKER_MAP_PORTRAIT_PX = exports.PICKER_MAP_MIN_PX = exports.STRIP_HINT_WIDTH_PX = exports.captionFits = exports.MIN_BOX_WIDTH_CAPTION_PX = exports.MIN_BOX_WIDTH_NOT_FOUND_PX = void 0;
/**
 * Where each app of a scene opens. Tiles and scenes are shared by every PC, but a screen id
 * belongs to one PC, so the choices are kept per PC. Pure helpers only, free of React Native.
 */
exports.PLACEMENT_LAYOUTS = ['keep', 'full', 'left', 'right'];
exports.MAX_PLACEMENT_PCS = 10;
exports.MAX_PLACEMENT_KEY_LENGTH = 128;
exports.MAX_PLACEMENT_NUMBER = 8;
exports.MAX_PLACEMENT_SIZE = 100_000;
const SCREEN_ID_RE = /^scr:[0-9a-f]{16}$/;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const isRecord = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isWhole = (value, min, max) => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const isKey = (key) => key.length > 0 && key.length <= exports.MAX_PLACEMENT_KEY_LENGTH && !FORBIDDEN_KEYS.has(key);
const isPlacementLayout = (value) => typeof value === 'string' && exports.PLACEMENT_LAYOUTS.includes(value);
exports.isPlacementLayout = isPlacementLayout;
/** One placement, or null when anything is off. Unknown keys are dropped. */
const parsePlacement = (value) => {
    if (!isRecord(value))
        return null;
    const { screenId, layout, number, width, height } = value;
    if (typeof screenId !== 'string' || !SCREEN_ID_RE.test(screenId))
        return null;
    if (!(0, exports.isPlacementLayout)(layout))
        return null;
    if (!isWhole(number, 1, exports.MAX_PLACEMENT_NUMBER))
        return null;
    if (!isWhole(width, 1, exports.MAX_PLACEMENT_SIZE) || !isWhole(height, 1, exports.MAX_PLACEMENT_SIZE)) {
        return null;
    }
    return { screenId, layout, number, width, height };
};
exports.parsePlacement = parsePlacement;
/**
 * Cleans saved placements one by one, so a bad one never costs the others. Only tiles in
 * `itemIds` keep a placement. Returns undefined when nothing is left.
 */
const parsePlacements = (value, itemIds) => {
    if (!isRecord(value))
        return undefined;
    const allowed = new Set(itemIds);
    const result = Object.create(null);
    let pcs = 0;
    for (const [pcId, tiles] of Object.entries(value)) {
        if (!isKey(pcId) || !isRecord(tiles))
            continue;
        if (pcs >= exports.MAX_PLACEMENT_PCS)
            break;
        const kept = Object.create(null);
        for (const [tileId, entry] of Object.entries(tiles)) {
            if (!isKey(tileId) || !allowed.has(tileId))
                continue;
            const placement = (0, exports.parsePlacement)(entry);
            if (placement)
                kept[tileId] = placement;
        }
        if (Object.keys(kept).length === 0)
            continue;
        result[pcId] = { ...kept };
        pcs += 1;
    }
    return pcs > 0 ? { ...result } : undefined;
};
exports.parsePlacements = parsePlacements;
/** The same placements without the tiles that are not in `itemIds`. */
const prunePlacements = (placements, itemIds) => (placements ? (0, exports.parsePlacements)(placements, itemIds) : undefined);
exports.prunePlacements = prunePlacements;
const placementFor = (placements, pcId, tileId) => pcId && placements && Object.prototype.hasOwnProperty.call(placements, pcId)
    ? placements[pcId][tileId]
    : undefined;
exports.placementFor = placementFor;
/** Sets (or with null removes) one tile's placement for one PC, leaving all others as they are. */
const withPlacement = (placements, pcId, tileId, placement) => {
    if (!isKey(pcId) || !isKey(tileId))
        return placements;
    const next = { ...(placements ?? {}) };
    const tiles = { ...(next[pcId] ?? {}) };
    if (placement)
        tiles[tileId] = placement;
    else
        delete tiles[tileId];
    if (Object.keys(tiles).length > 0)
        next[pcId] = tiles;
    else
        delete next[pcId];
    return Object.keys(next).length > 0 ? next : undefined;
};
exports.withPlacement = withPlacement;
/**
 * Updates the remembered number and size of known screens from the PC's list. Returns the very
 * same object when nothing changed, so nothing gets saved for nothing.
 */
const refreshPlacements = (placements, pcId, screens) => {
    if (!placements || screens.length === 0 || !placements[pcId])
        return placements;
    const byId = new Map(screens.map((screen) => [screen.id, screen]));
    let changed = false;
    const tiles = {};
    for (const [tileId, placement] of Object.entries(placements[pcId])) {
        const screen = byId.get(placement.screenId);
        if (screen &&
            (screen.number !== placement.number ||
                screen.width !== placement.width ||
                screen.height !== placement.height)) {
            changed = true;
            tiles[tileId] = {
                ...placement,
                number: screen.number,
                width: screen.width,
                height: screen.height
            };
        }
        else {
            tiles[tileId] = placement;
        }
    }
    return changed ? { ...placements, [pcId]: tiles } : placements;
};
exports.refreshPlacements = refreshPlacements;
/** Screens some scene of this PC uses that the PC no longer lists. No list means none missing. */
const missingScreens = (scenes, pcId, connected) => {
    if (!pcId || !connected || connected.length === 0)
        return [];
    const known = new Set(connected.map((screen) => screen.id));
    const taken = new Set(connected.map((screen) => screen.number));
    const found = new Map();
    for (const scene of scenes) {
        const tiles = scene.placements?.[pcId];
        if (!tiles)
            continue;
        for (const placement of Object.values(tiles)) {
            if (!known.has(placement.screenId) && !found.has(placement.screenId)) {
                found.set(placement.screenId, placement);
            }
        }
    }
    const ordered = [...found.values()].sort((a, b) => a.number - b.number);
    return ordered.map((placement) => {
        let number = placement.number;
        while (taken.has(number))
            number += 1;
        taken.add(number);
        return { id: placement.screenId, number, width: placement.width, height: placement.height };
    });
};
exports.missingScreens = missingScreens;
/** The number shown for a screen id: a connected screen's own, or the missing one's. */
const screenNumberOf = (screenId, connected, missing, remembered) => {
    const screen = connected?.find((candidate) => candidate.id === screenId);
    if (screen)
        return screen.number;
    const gone = missing.find((candidate) => candidate.id === screenId);
    if (gone)
        return gone.number;
    return remembered ?? null;
};
exports.screenNumberOf = screenNumberOf;
const layoutLabel = (layout) => layout === 'keep'
    ? 'Keep size'
    : layout === 'full'
        ? 'Full'
        : layout === 'left'
            ? 'Left half'
            : 'Right half';
exports.layoutLabel = layoutLabel;
const PLACE_CODES = [
    'moving_off',
    'no_window',
    'fullscreen',
    'screen_missing',
    'blocked',
    'failed'
];
exports.MAX_PLACE_MESSAGE_LENGTH = 200;
const MAX_PLACE_ID_LENGTH = 128;
/** Reads a place.result strictly. Anything unexpected gives null. */
const parsePlaceResult = (value) => {
    if (!isRecord(value))
        return null;
    const { id, ok, code, message } = value;
    if (typeof id !== 'string' || id.length === 0 || id.length > MAX_PLACE_ID_LENGTH)
        return null;
    if (typeof ok !== 'boolean' || typeof message !== 'string')
        return null;
    if (code !== undefined && (typeof code !== 'string' || !PLACE_CODES.includes(code)))
        return null;
    return {
        id,
        ok,
        ...(code !== undefined ? { code: code } : {}),
        message: message.slice(0, exports.MAX_PLACE_MESSAGE_LENGTH)
    };
};
exports.parsePlaceResult = parsePlaceResult;
const canOfferPlacing = (manage) => typeof manage?.move === 'boolean';
exports.canOfferPlacing = canOfferPlacing;
/** The `place` of a scene launch, or undefined: only for the active PC, only when offered. */
const launchPlace = (placements, pcId, tileId, manage) => {
    if (!(0, exports.canOfferPlacing)(manage))
        return undefined;
    const placement = (0, exports.placementFor)(placements, pcId, tileId);
    return placement ? { screenId: placement.screenId, layout: placement.layout } : undefined;
};
exports.launchPlace = launchPlace;
// ------------------------------------------------------------------------------ notices
/** How long after the last launch place results are still added to the notice. */
exports.PLACE_RESULT_WINDOW_MS = 15_000;
const startPlaceRun = (entries) => ({
    waiting: new Map(entries),
    missing: [],
    off: false,
    fullScreen: [],
    failed: []
});
exports.startPlaceRun = startPlaceRun;
/** Takes a result into the run. Results of other launches, or a second one, are ignored. */
const acceptPlaceResult = (run, result) => {
    const entry = run.waiting.get(result.id);
    if (!entry)
        return null;
    const waiting = new Map(run.waiting);
    waiting.delete(result.id);
    const next = { ...run, waiting };
    if (result.code === 'moving_off')
        return { ...next, off: true };
    if (result.code === 'fullscreen')
        return { ...next, fullScreen: [...run.fullScreen, entry] };
    if (result.code === 'screen_missing')
        return { ...next, missing: [...run.missing, entry] };
    if (!result.ok)
        return { ...next, failed: [...run.failed, entry] };
    return next;
};
exports.acceptPlaceResult = acceptPlaceResult;
/** 'Discord', or 'Discord and 2 more'. */
const nameList = (entries) => entries.length <= 1
    ? (entries[0]?.name ?? '')
    : `${entries[0].name} and ${entries.length - 1} more`;
exports.nameList = nameList;
const numbersText = (numbers) => numbers.length === 1
    ? `Screen ${numbers[0]} isn't connected`
    : `Screens ${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]} aren't connected`;
/** The sentence parts a run adds to the notice, in the order: missing, off, full screen, failed. */
const placeNoticeParts = (run, mainNumber) => {
    const parts = [];
    if (run.missing.length > 0) {
        const numbers = [
            ...new Set(run.missing.flatMap((entry) => (entry.missingNumber ? [entry.missingNumber] : [])))
        ].sort((a, b) => a - b);
        const opened = `${(0, exports.nameList)(run.missing)} opened on Screen ${mainNumber}`;
        parts.push(numbers.length > 0 ? `${numbersText(numbers)}, ${opened}` : opened);
    }
    if (run.off)
        parts.push('Moving windows is off on your PC');
    if (run.fullScreen.length > 0) {
        parts.push(run.fullScreen.length === 1
            ? `${run.fullScreen[0].name} is full screen and was left where it is`
            : `${(0, exports.nameList)(run.fullScreen)} are full screen and were left where they are`);
    }
    if (run.failed.length > 0)
        parts.push(`Couldn't move ${(0, exports.nameList)(run.failed)}`);
    return parts;
};
exports.placeNoticeParts = placeNoticeParts;
/** The scene notice with what the PC said about the moves added after it, as one line. */
const placeNotice = (base, run, mainNumber) => {
    const parts = (0, exports.placeNoticeParts)(run, mainNumber);
    return parts.length > 0 ? `${base}. ${parts.join('. ')}` : base;
};
exports.placeNotice = placeNotice;
/** Whether place results may still be added: within the window, and not after a new run. */
const placeResultsOpen = (lastLaunchAt, now) => now - lastLaunchAt <= exports.PLACE_RESULT_WINDOW_MS;
exports.placeResultsOpen = placeResultsOpen;
// ------------------------------------------------------------------------- picker and strip
exports.PICKER_SUBTITLE = 'The number on each app in the strip is its screen.';
exports.PICKER_NOTE = 'TapBridge moves the window after the app opens. Full-screen games are left where they are.';
exports.PICKER_NOTE_SHORT = 'Full-screen games stay where they are.';
exports.PICKER_MOVE_OFF_NOTE = 'Moving windows is off. Turn on Move windows in TapBridge on your PC.';
exports.PICKER_FILL_LABEL = 'HOW IT FILLS THE SCREEN';
exports.NOT_FOUND_TEXT = 'Not found';
exports.HINT_PICK = 'Tap to pick\na screen';
exports.HINT_DRAG = 'Drag to\nreorder';
exports.MAP_CAPTION_MAX_CHARS = 10;
const pickerTitle = (name) => `${name} opens on`;
exports.pickerTitle = pickerTitle;
/** The strip's hint: how to pick a screen until one app has a screen, then how to reorder. */
const stripHint = (canPlace, anyChosen) => canPlace && !anyChosen ? exports.HINT_PICK : exports.HINT_DRAG;
exports.stripHint = stripHint;
const stripLabel = (name, index, count, screenNumber) => `${name}, step ${index + 1} of ${count}${screenNumber ? `, opens on Screen ${screenNumber}` : ''}`;
exports.stripLabel = stripLabel;
const screenButtonLabel = (screen) => `Screen ${screen.number}, ${screen.width} \u00d7 ${screen.height}${screen.main ? ', main screen' : ''}`;
exports.screenButtonLabel = screenButtonLabel;
/** The caption under a screen's number: MAIN, else the first other app set to it, else nothing. */
const mapCaption = (screen, otherNames, maxChars = exports.MAP_CAPTION_MAX_CHARS) => {
    if (screen.main)
        return 'MAIN';
    const first = otherNames[0];
    if (!first)
        return '';
    return (first.length > maxChars ? `${first.slice(0, maxChars - 1)}\u2026` : first).toUpperCase();
};
exports.mapCaption = mapCaption;
/** Where a picker starts: the app's own choice, or the main screen with its size kept. */
const pickerStart = (current, screens) => {
    if (current)
        return { screenId: current.screenId, layout: current.layout };
    const main = screens.find((screen) => screen.main) ?? screens[0];
    return main ? { screenId: main.id, layout: 'keep' } : null;
};
exports.pickerStart = pickerStart;
/** The placement to save for a choice, with the screen's number and size as they are now. */
const buildPlacement = (screenId, layout, connected, missing) => {
    const screen = connected.find((candidate) => candidate.id === screenId);
    const gone = missing.find((candidate) => candidate.id === screenId);
    const source = screen ?? gone;
    if (!source)
        return null;
    return (0, exports.parsePlacement)({
        screenId,
        layout,
        number: Math.min(source.number, exports.MAX_PLACEMENT_NUMBER),
        width: screen ? screen.width : gone.width,
        height: screen ? screen.height : gone.height
    });
};
exports.buildPlacement = buildPlacement;
/** The names of the other apps of this scene set to each screen, in strip order. */
const otherAppsByScreen = (placements, pcId, order, exceptId) => {
    const result = new Map();
    for (const item of order) {
        if (item.id === exceptId)
            continue;
        const placement = (0, exports.placementFor)(placements, pcId, item.id);
        if (!placement)
            continue;
        result.set(placement.screenId, [...(result.get(placement.screenId) ?? []), item.name]);
    }
    return result;
};
exports.otherAppsByScreen = otherAppsByScreen;
// ---------------------------------------------------------------------- missing screens
const missingSubtitle = (connected, total) => `${connected} of ${total} screens connected`;
exports.missingSubtitle = missingSubtitle;
/** The notice for screens that are chosen in a scene but not connected. */
const missingNotice = (missing, appNamesByScreen, mainNumber) => {
    if (missing.length === 0)
        return null;
    if (missing.length === 1) {
        const names = appNamesByScreen.get(missing[0].id) ?? [];
        const who = (0, exports.nameList)(names.map((name) => ({ name, missingNumber: null })));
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
exports.missingNotice = missingNotice;
const missingRowTitle = (missing) => `Screen ${missing.number}`;
exports.missingRowTitle = missingRowTitle;
const missingRowDetail = (missing) => `Not connected \u00b7 last seen ${missing.width} \u00d7 ${missing.height}`;
exports.missingRowDetail = missingRowDetail;
/** Names of the apps (in any scene of this PC) set to each missing screen, without repeats. */
const appNamesOnMissing = (scenes, pcId, missing, nameOf) => {
    const result = new Map();
    if (!pcId)
        return result;
    const ids = new Set(missing.map((entry) => entry.id));
    for (const scene of scenes) {
        for (const [tileId, placement] of Object.entries(scene.placements?.[pcId] ?? {})) {
            if (!ids.has(placement.screenId))
                continue;
            const name = nameOf(tileId);
            if (!name)
                continue;
            const names = result.get(placement.screenId) ?? [];
            if (!names.includes(name))
                result.set(placement.screenId, [...names, name]);
        }
    }
    return result;
};
exports.appNamesOnMissing = appNamesOnMissing;
/** The apps of a scene run that were sent with a `place`, ready for `startPlaceRun`. */
const placeRunEntries = (placements, pcId, order, manage, screens, missing) => {
    const entries = new Map();
    for (const item of order) {
        if (!(0, exports.launchPlace)(placements, pcId, item.id, manage))
            continue;
        const placement = (0, exports.placementFor)(placements, pcId, item.id);
        const connected = screens.some((screen) => screen.id === placement.screenId);
        entries.set(item.id, {
            name: item.name,
            missingNumber: connected
                ? null
                : (0, exports.screenNumberOf)(placement.screenId, screens, missing, placement.number)
        });
    }
    return entries;
};
exports.placeRunEntries = placeRunEntries;
// ------------------------------------------------------------------------------ map texts
/** Smallest screen box (in px) that still has room for a caption under the number. */
exports.MIN_BOX_HEIGHT_FOR_CAPTION_PX = 38;
exports.MIN_BOX_WIDTH_NOT_FOUND_PX = 46;
exports.MIN_BOX_WIDTH_CAPTION_PX = 34;
/** Whether the small text under a screen's number fits; otherwise it is left away. */
const captionFits = (kind, boxWidth, boxHeight) => boxHeight >= exports.MIN_BOX_HEIGHT_FOR_CAPTION_PX &&
    boxWidth >= (kind === 'notFound' ? exports.MIN_BOX_WIDTH_NOT_FOUND_PX : exports.MIN_BOX_WIDTH_CAPTION_PX);
exports.captionFits = captionFits;
/** The two-line hint's width in the strip. */
exports.STRIP_HINT_WIDTH_PX = 68;
const PICKER_LANDSCAPE_FIXED_PX = 212;
exports.PICKER_MAP_MIN_PX = 60;
exports.PICKER_MAP_PORTRAIT_PX = 160;
exports.PICKER_MAP_LANDSCAPE_PX = 120;
/** Tablets have the room for a bigger map: the sheet is 640 wide and the dialog is tall. */
exports.PICKER_MAP_TABLET_PORTRAIT_PX = 240;
exports.PICKER_MAP_TABLET_LANDSCAPE_PX = 200;
/**
 * The map gets what is left of the dialog after the header, label, chips and buttons, so a short
 * landscape window needs no scrolling; never less than 60 and never more than the design's height.
 * Tablets get a taller design height in both orientations.
 */
const pickerMapHeight = (landscape, dialogHeight, tablet = false) => {
    if (!landscape)
        return tablet ? exports.PICKER_MAP_TABLET_PORTRAIT_PX : exports.PICKER_MAP_PORTRAIT_PX;
    const design = tablet ? exports.PICKER_MAP_TABLET_LANDSCAPE_PX : exports.PICKER_MAP_LANDSCAPE_PX;
    const room = Number.isFinite(dialogHeight) ? dialogHeight - PICKER_LANDSCAPE_FIXED_PX : design;
    return Math.max(exports.PICKER_MAP_MIN_PX, Math.min(design, room));
};
exports.pickerMapHeight = pickerMapHeight;
