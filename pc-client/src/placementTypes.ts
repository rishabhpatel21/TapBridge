/** Wire types for placing a launched window on a screen. Shared by protocol and placement. */
export const WINDOW_LAYOUTS = ['keep', 'full', 'left', 'right'] as const;
export type WindowLayout = (typeof WINDOW_LAYOUTS)[number];

export type PlaceRequest = { screenId: string; layout: WindowLayout };

export type PlaceResultCode =
  'moving_off' | 'no_window' | 'fullscreen' | 'screen_missing' | 'blocked' | 'failed';

export type PlaceResult = { ok: boolean; code?: PlaceResultCode; message: string };

const SCREEN_ID_RE = /^scr:[0-9a-f]{16}$/;

export const isWindowLayout = (value: unknown): value is WindowLayout =>
  typeof value === 'string' && (WINDOW_LAYOUTS as readonly string[]).includes(value);

export const isValidScreenId = (value: unknown): value is string =>
  typeof value === 'string' && SCREEN_ID_RE.test(value);

/** Accepts exactly { screenId, layout }. Anything else, extra keys included, is rejected. */
export const parsePlaceRequest = (value: unknown): PlaceRequest | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  const place = value as Record<string, unknown>;
  if (keys.length !== 2 || !keys.includes('screenId') || !keys.includes('layout')) return null;
  if (!isValidScreenId(place.screenId) || !isWindowLayout(place.layout)) return null;
  return { screenId: place.screenId, layout: place.layout };
};
