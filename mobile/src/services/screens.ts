import type { RunningApp, Screen, ScreensIdentifyResult } from '../types/ws';

/**
 * Pure helpers for the PC's screens: reading what the PC sent, ordering them, drawing a small
 * map of how they are arranged, and the texts shown next to them. Nothing here talks to the
 * network or to React, so it can be tested on its own.
 */

export const MAX_SCREENS = 8;
/** How long the Identify button waits for the PC's answer before it works again. */
export const IDENTIFY_WAIT_MS = 5_000;
/** After a good answer the numbers are showing and the PC refuses another request, so the button rests. */
export const IDENTIFY_COOLDOWN_MS = 3_000;
/** How much of its true size a screen is drawn at, so touching screens show a gap. */
export const SCREEN_DRAW_FACTOR = 0.94;
export const MAX_MAP_ICONS = 3;
export const IDENTIFY_NOTE = 'Shows a big number on each screen for 3 seconds.';
export const IDENTIFY_NOTE_SHORT = 'Identify shows a number on each screen for 3 seconds.';
export const IDENTIFY_FAILED_NOTICE = "Couldn't reach your PC. Try again.";

const MAX_ID_LENGTH = 64;
const MAX_COORDINATE = 1_000_000;
const MAX_SIZE = 100_000;
const MAX_SCREEN_IDS_PER_APP = MAX_SCREENS;
const MAX_NAME_LENGTH = 60;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isWhole = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= limit;

/** Keeps well formed screens, drops repeats, and returns them by number, at most 8. */
export const parseScreens = (value: unknown): Screen[] => {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  const numbers = new Set<number>();
  const screens: Screen[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    const { id, number, main, x, y, width, height } = entry;
    if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID_LENGTH) continue;
    if (!isWhole(number, MAX_SCREENS) || number < 1) continue;
    if (typeof main !== 'boolean') continue;
    if (!isWhole(x, MAX_COORDINATE) || !isWhole(y, MAX_COORDINATE)) continue;
    if (!isWhole(width, MAX_SIZE) || !isWhole(height, MAX_SIZE) || width < 1 || height < 1) {
      continue;
    }
    if (ids.has(id) || numbers.has(number)) continue;
    ids.add(id);
    numbers.add(number);
    screens.push({ id, number, main, x, y, width, height });
    if (screens.length >= MAX_SCREENS) break;
  }
  screens.sort((a, b) => a.number - b.number);
  // Only one screen is the main one: the first that says so.
  let mainTaken = false;
  return screens.map((screen) => {
    if (!screen.main) return screen;
    if (mainTaken) return { ...screen, main: false };
    mainTaken = true;
    return screen;
  });
};

/** The screen ids of a running app, as the PC listed them. */
export const parseScreenIds = (value: unknown): string[] | null => {
  if (!Array.isArray(value)) return null;
  const ids: string[] = [];
  for (const id of value) {
    if (typeof id !== 'string' || id.length === 0 || id.length > MAX_ID_LENGTH) continue;
    if (!ids.includes(id)) ids.push(id);
    if (ids.length >= MAX_SCREEN_IDS_PER_APP) break;
  }
  return ids.length > 0 ? ids : null;
};

export const parseIdentifyResult = (value: unknown): ScreensIdentifyResult | null => {
  if (!isRecord(value)) return null;
  if (typeof value.ok !== 'boolean' || typeof value.message !== 'string') return null;
  return { ok: value.ok, message: value.message.slice(0, 200) };
};

/** Left to right as they sit on the desk, then top to bottom. */
export const screensInOrder = (screens: Screen[]): Screen[] =>
  [...screens].sort((a, b) => a.x - b.x || a.y - b.y || a.number - b.number);

export const sizeText = (screen: Pick<Screen, 'width' | 'height'>): string =>
  `${screen.width} \u00d7 ${screen.height}`;

// ---------------------------------------------------------------------------- the map

export type ScreenRect = { id: string; left: number; top: number; width: number; height: number };

/**
 * Places the screens in a box the way they sit on the desk: one scale for all of them, so their
 * proportions and relative sizes are true, the whole arrangement centred and inside the box.
 * Each is drawn slightly smaller than its true size, so screens that touch still show a gap.
 */
export const fitScreens = (
  screens: Screen[],
  boxWidth: number,
  boxHeight: number
): ScreenRect[] => {
  if (screens.length === 0 || !(boxWidth > 0) || !(boxHeight > 0)) return [];
  const minX = Math.min(...screens.map((s) => s.x));
  const minY = Math.min(...screens.map((s) => s.y));
  const maxX = Math.max(...screens.map((s) => s.x + s.width));
  const maxY = Math.max(...screens.map((s) => s.y + s.height));
  const scale = Math.min(boxWidth / (maxX - minX), boxHeight / (maxY - minY));
  const offsetX = (boxWidth - (maxX - minX) * scale) / 2;
  const offsetY = (boxHeight - (maxY - minY) * scale) / 2;
  return screens.map((screen) => {
    const width = screen.width * scale * SCREEN_DRAW_FACTOR;
    const height = screen.height * scale * SCREEN_DRAW_FACTOR;
    const centreX = offsetX + (screen.x - minX + screen.width / 2) * scale;
    const centreY = offsetY + (screen.y - minY + screen.height / 2) * scale;
    return { id: screen.id, left: centreX - width / 2, top: centreY - height / 2, width, height };
  });
};

export const MAP_STAND_HEIGHT = 3;
export const MAP_STAND_GAP = 2;
export const MAP_NECK_WIDTH = 8;
export const MAP_NECK_HEIGHT = 4;
/** The neck is only drawn when the screen box itself is at least this high. */
export const MAP_NECK_MIN_BOX_HEIGHT = 30;

export type ScreenDrawing = { boxHeight: number; neck: boolean; stand: boolean };

/**
 * How a screen's rectangle is split: the box, a small neck and the stand. All of it stays inside
 * the rectangle. Without a neck the stand sits a little below the box, as before.
 */
export const screenDrawing = (rectHeight: number): ScreenDrawing => {
  const withNeck = rectHeight - MAP_NECK_HEIGHT - MAP_STAND_HEIGHT;
  if (withNeck >= MAP_NECK_MIN_BOX_HEIGHT) return { boxHeight: withNeck, neck: true, stand: true };
  const plain = rectHeight - MAP_STAND_HEIGHT - MAP_STAND_GAP;
  if (plain >= 1)
    return { boxHeight: Math.max(1, Math.min(plain, rectHeight)), neck: false, stand: true };
  return { boxHeight: Math.max(1, rectHeight), neck: false, stand: false };
};

/** A colour string with another opacity, for the muted outline. Others are returned as they are. */
export const withAlpha = (color: string, alpha: number): string => {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(color);
  return rgba ? `rgba(${rgba[1]}, ${rgba[2]}, ${rgba[3]}, ${alpha})` : color;
};

// ----------------------------------------------------------------------------- apps

/** The apps that have a window on the screen, in the order of the list. */
export const appsOnScreen = (apps: RunningApp[] | null, screenId: string): RunningApp[] =>
  (apps ?? []).filter((app) => app.screenIds?.includes(screenId) === true);

/** 'Chrome, VS Code +1': at most two names, then how many more. Empty when there are none. */
export const appsText = (apps: Pick<RunningApp, 'name'>[]): string => {
  if (apps.length === 0) return '';
  const names = apps.slice(0, 2).map((app) => app.name.slice(0, MAX_NAME_LENGTH));
  const text = names.join(', ');
  return apps.length > 2 ? `${text} +${apps.length - 2}` : text;
};

// ------------------------------------------------------------------------------ texts

/** The row suffix ' · Screen 2', or '' when the PC has one screen or does not say. */
export const screenSuffix = (app: RunningApp, screens: Screen[]): string => {
  if (screens.length < 2 || !app.screenIds) return '';
  for (const id of app.screenIds) {
    const screen = screens.find((candidate) => candidate.id === id);
    if (screen) return ` \u00b7 Screen ${screen.number}`;
  }
  return '';
};

export const screensSubtitle = (count: number, pcName: string): string =>
  `${count} ${count === 1 ? 'screen' : 'screens'} on ${pcName}`;

export const screenTitle = (screen: Screen): string =>
  screen.main ? `Screen ${screen.number} \u00b7 Main` : `Screen ${screen.number}`;

export const screenDetail = (screen: Screen, apps: RunningApp[] | null): string => {
  const names = appsText(appsOnScreen(apps, screen.id));
  return names ? `${sizeText(screen)} \u00b7 ${names}` : sizeText(screen);
};

export type ScreenRow = {
  id: string;
  number: number;
  title: string;
  detail: string;
  label: string;
};

/** One row per screen, left to right. */
export const buildScreenRows = (screens: Screen[], apps: RunningApp[] | null): ScreenRow[] =>
  screensInOrder(screens).map((screen) => {
    const title = screenTitle(screen);
    const detail = screenDetail(screen, apps);
    return { id: screen.id, number: screen.number, title, detail, label: `${title}, ${detail}` };
  });

// ---------------------------------------------------------------------------- identify

export type ScreensManage = { close: boolean; screens?: true; move?: boolean } | null;

/** The message that asks for Identify, or null when the PC did not say it can (older PC apps). */
export const screensIdentifyMessage = (manage: ScreensManage) =>
  manage?.screens === true ? ({ type: 'screens.identify' } as const) : null;

/** The screens button shows only when the PC reports two or more screens. */
export const showScreensButton = (manage: ScreensManage, screens: Screen[]): boolean =>
  manage?.screens === true && screens.length >= 2;

/** Whether the button must rest after this answer: only a good one starts the numbers. */
export const identifyCooldown = (result: ScreensIdentifyResult | null): boolean =>
  result?.ok === true;

/** A failed answer is told in the sheet. A good one needs no words. */
export const identifyNotice = (result: ScreensIdentifyResult | null): string | null =>
  result && !result.ok ? result.message : null;

// ----------------------------------------------------------------- screens that are missing

const MISSING_GAP_RATIO = 0.08;

/**
 * The connected screens and, at the right end, the missing ones at their last known size, all in
 * one scale and inside the box. A missing screen sits level with the top of the others.
 */
export const fitScreensWithMissing = (
  screens: Screen[],
  missing: readonly { id: string; number: number; width: number; height: number }[],
  boxWidth: number,
  boxHeight: number
): ScreenRect[] => {
  if (missing.length === 0) return fitScreens(screens, boxWidth, boxHeight);
  const right = screens.length > 0 ? Math.max(...screens.map((s) => s.x + s.width)) : 0;
  const top = screens.length > 0 ? Math.min(...screens.map((s) => s.y)) : 0;
  const widest = Math.max(...missing.map((entry) => entry.width), ...screens.map((s) => s.width));
  const gap = Math.round(widest * MISSING_GAP_RATIO);
  let x = right + gap;
  const placed: Screen[] = missing.map((entry) => {
    const screen: Screen = {
      id: entry.id,
      number: entry.number,
      main: false,
      x,
      y: top,
      width: entry.width,
      height: entry.height
    };
    x += entry.width + gap;
    return screen;
  });
  return fitScreens([...screens, ...placed], boxWidth, boxHeight);
};

/** The screens button also shows when a screen is missing, even if only one is connected. */
export const showScreensButtonOrMissing = (
  manage: ScreensManage,
  screens: Screen[],
  missingCount: number
): boolean => manage?.screens === true && (screens.length >= 2 || missingCount > 0);
