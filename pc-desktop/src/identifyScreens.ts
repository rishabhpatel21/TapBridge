import crypto from 'crypto';
import type { BrowserWindow, BrowserWindowConstructorOptions, Rectangle } from 'electron';

/**
 * Shows a big number on each screen for a few seconds when a phone asks "which screen is
 * which?". The logic lives here, apart from Electron, so it can be tested: main.ts hands in
 * the real screen, BrowserWindow and theme.
 *
 * The windows are only a picture. They cannot take focus, ignore the mouse, hide from the
 * taskbar and run no script, so they never change which window the owner is working in.
 */

export type IdentifyScreen = {
  number: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type IdentifyTheme = 'dark' | 'light';

export const IDENTIFY_MAX_SCREENS = 8;
export const IDENTIFY_DURATION_MS = 3_000;
/** The visible time starts once the pages have loaded; a page slower than this is not shown. */
export const IDENTIFY_LOAD_TIMEOUT_MS = 1_000;
export const IDENTIFY_CARD_SIZE = 280;
/** After the cards close, Electron may report "all windows closed". That must not quit the app. */
export const IDENTIFY_QUIT_GUARD_MS = 2_000;

/** Colours from the desktop app's own theme variables (--bg-elevated, --accent, --text, --muted). */
export const IDENTIFY_PALETTE: Record<
  IdentifyTheme,
  { card: string; accent: string; text: string; detail: string }
> = {
  dark: { card: '#1c1c1c', accent: '#dbfac4', text: '#faf9f5', detail: '#9b9a95' },
  light: { card: '#ecebe5', accent: '#080808', text: '#080808', detail: '#6b6a66' }
};

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** The screens of a control event, or null when anything about it is wrong. */
export const parseIdentifyScreens = (value: unknown): IdentifyScreen[] | null => {
  if (!Array.isArray(value) || value.length === 0 || value.length > IDENTIFY_MAX_SCREENS) {
    return null;
  }
  const seen = new Set<number>();
  const screens: IdentifyScreen[] = [];
  for (const item of value as unknown[]) {
    if (typeof item !== 'object' || item === null) return null;
    const row = item as Record<string, unknown>;
    if (
      !isFiniteNumber(row.number) ||
      !Number.isInteger(row.number) ||
      row.number < 1 ||
      row.number > IDENTIFY_MAX_SCREENS ||
      seen.has(row.number) ||
      !isFiniteNumber(row.x) ||
      !isFiniteNumber(row.y) ||
      !isFiniteNumber(row.width) ||
      !isFiniteNumber(row.height) ||
      row.width <= 0 ||
      row.height <= 0
    ) {
      return null;
    }
    seen.add(row.number);
    screens.push({
      number: row.number,
      x: row.x,
      y: row.y,
      width: row.width,
      height: row.height
    });
  }
  return screens;
};

export const sizeLabel = (screen: IdentifyScreen): string =>
  `${Math.round(screen.width)} \u00d7 ${Math.round(screen.height)}`;

const STYLE = (colors: (typeof IDENTIFY_PALETTE)[IdentifyTheme], fontFace: string): string =>
  `${fontFace}
html, body { margin: 0; width: 100%; height: 100%; background: transparent; overflow: hidden; }
body { font-family: 'Geist', 'Segoe UI', system-ui, sans-serif; }
.card { box-sizing: border-box; width: 100%; height: 100%; border-radius: 36px; border: 3px solid ${colors.accent}; background: ${colors.card}; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.number { font-size: 150px; line-height: 1; font-weight: 700; color: ${colors.accent}; }
.title { margin-top: 6px; font-size: 24px; font-weight: 600; color: ${colors.text}; }
.detail { margin-top: 4px; font-size: 15px; font-weight: 400; color: ${colors.detail}; }`;

/**
 * The card as one HTML page: no script, and a policy that allows only its own style and font.
 * Only validated numbers go into the text.
 */
export const buildIdentifyHtml = (
  screen: IdentifyScreen,
  theme: IdentifyTheme,
  fontBase64: string | null
): string => {
  const fontFace = fontBase64
    ? `@font-face { font-family: 'Geist'; font-weight: 100 900; src: url(data:font/woff2;base64,${fontBase64}) format('woff2'); }`
    : '';
  const style = STYLE(IDENTIFY_PALETTE[theme], fontFace);
  const hash = crypto.createHash('sha256').update(style).digest('base64');
  const policy = `default-src 'none'; style-src 'sha256-${hash}'; font-src data:`;
  return (
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">` +
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    `<title>Screen ${screen.number}</title><style>${style}</style></head><body>` +
    `<div class="card"><div class="number">${screen.number}</div>` +
    `<div class="title">Screen ${screen.number}</div>` +
    `<div class="detail">${sizeLabel(screen)}</div></div></body></html>`
  );
};

export const identifyDataUrl = (html: string): string =>
  `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;

/** Window options for one card: a picture that cannot take focus, clicks or a taskbar slot. */
export const identifyWindowOptions = (bounds: Rectangle): BrowserWindowConstructorOptions => ({
  x: bounds.x,
  y: bounds.y,
  width: IDENTIFY_CARD_SIZE,
  height: IDENTIFY_CARD_SIZE,
  show: false,
  frame: false,
  transparent: true,
  resizable: false,
  movable: false,
  minimizable: false,
  maximizable: false,
  fullscreenable: false,
  alwaysOnTop: true,
  focusable: false,
  skipTaskbar: true,
  hasShadow: false,
  webPreferences: {
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    javascript: false,
    webSecurity: true
  }
});

/** A card centred on a display's bounds. */
export const centreOn = (display: Rectangle): Rectangle => ({
  x: Math.round(display.x + (display.width - IDENTIFY_CARD_SIZE) / 2),
  y: Math.round(display.y + (display.height - IDENTIFY_CARD_SIZE) / 2),
  width: IDENTIFY_CARD_SIZE,
  height: IDENTIFY_CARD_SIZE
});

// -------------------------------------------------------------------------- the controller

type CardWindow = Pick<
  BrowserWindow,
  | 'loadURL'
  | 'showInactive'
  | 'setBounds'
  | 'setIgnoreMouseEvents'
  | 'setAlwaysOnTop'
  | 'close'
  | 'isDestroyed'
>;

type OpenCard = { win: CardWindow; bounds: Rectangle; loaded: Promise<boolean> };

export type IdentifyDeps = {
  screenApi: {
    screenToDipRect?: (window: null, rect: Rectangle) => Rectangle;
    getDisplayMatching: (rect: Rectangle) => { bounds: Rectangle };
  };
  createWindow: (options: BrowserWindowConstructorOptions) => CardWindow;
  getTheme: () => Promise<IdentifyTheme>;
  readFont?: () => Buffer | null;
  setTimer?: (callback: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  now?: () => number;
  platform?: NodeJS.Platform;
};

export type IdentifyController = {
  /** Handles the event as it came from the server. Anything invalid is ignored. */
  handleEvent: (screens: unknown) => Promise<void>;
  closeAll: () => void;
  isShowing: () => boolean;
  /** True once, right after the cards closed, so an "all windows closed" must not quit. */
  takeRecentlyClosed: () => boolean;
};

export const createIdentifyController = (deps: IdentifyDeps): IdentifyController => {
  const setTimer = deps.setTimer ?? ((callback, ms) => setTimeout(callback, ms));
  const clearTimer = deps.clearTimer ?? ((handle) => clearTimeout(handle as NodeJS.Timeout));
  const now = deps.now ?? Date.now;
  const platform = deps.platform ?? process.platform;
  let windows: CardWindow[] = [];
  let timer: unknown = null;
  let closedAt: number | null = null;
  // Each event gets a number, so a slow one cannot show cards after a newer one began.
  let generation = 0;

  const boundsFor = (screen: IdentifyScreen): Rectangle => {
    const rect: Rectangle = {
      x: Math.round(screen.x),
      y: Math.round(screen.y),
      width: Math.max(1, Math.round(screen.width)),
      height: Math.max(1, Math.round(screen.height))
    };
    // The PC reports physical pixels. Electron works in DIPs; screenToDipRect exists on Windows only.
    const dip =
      platform === 'win32' && typeof deps.screenApi.screenToDipRect === 'function'
        ? deps.screenApi.screenToDipRect(null, rect)
        : rect;
    return centreOn(deps.screenApi.getDisplayMatching(dip).bounds);
  };

  const closeAll = (): void => {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
    const open = windows;
    windows = [];
    if (open.length === 0) return;
    closedAt = now();
    for (const win of open) {
      try {
        if (!win.isDestroyed()) win.close();
      } catch {
        // already gone
      }
    }
  };

  const openCard = (
    screen: IdentifyScreen,
    theme: IdentifyTheme,
    font: string | null
  ): OpenCard => {
    const bounds = boundsFor(screen);
    const win = deps.createWindow(identifyWindowOptions(bounds));
    windows.push(win);
    // On Windows a window made with x/y on a screen with another scale gets the wrong size
    // (electron/electron#51603), so the bounds are set again after creation and before showing.
    win.setBounds(bounds);
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    const loaded = win
      .loadURL(identifyDataUrl(buildIdentifyHtml(screen, theme, font)))
      .then(() => true)
      .catch(() => false);
    return { win, bounds, loaded };
  };

  /** True when the page loaded, false when it failed or took longer than the timeout. */
  const loadedInTime = (card: OpenCard): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      const handle = setTimer(() => resolve(false), IDENTIFY_LOAD_TIMEOUT_MS);
      void card.loaded.then((ok) => {
        clearTimer(handle);
        resolve(ok);
      });
    });

  const readFontBase64 = (): string | null => {
    try {
      return deps.readFont?.()?.toString('base64') ?? null;
    } catch {
      return null;
    }
  };

  const handleEvent = async (value: unknown): Promise<void> => {
    const screens = parseIdentifyScreens(value);
    if (!screens) return;
    generation += 1;
    const mine = generation;
    closeAll();
    let theme: IdentifyTheme = 'dark';
    try {
      theme = await deps.getTheme();
    } catch {
      theme = 'dark';
    }
    if (mine !== generation) return;
    const font = readFontBase64();
    const cards: OpenCard[] = [];
    try {
      for (const screen of screens) cards.push(openCard(screen, theme, font));
    } catch {
      closeAll();
      return;
    }
    const results = await Promise.all(cards.map(loadedInTime));
    // A newer event or closeAll came meanwhile and already closed these windows.
    if (mine !== generation) return;
    try {
      cards.forEach((card, index) => {
        if (!results[index] || card.win.isDestroyed()) return;
        card.win.setBounds(card.bounds);
        card.win.showInactive();
      });
    } catch {
      closeAll();
      return;
    }
    // The 3 seconds count from here, so the numbers are visible that long. A card that never
    // loaded is not shown, but this timer still closes it.
    timer = setTimer(closeAll, IDENTIFY_DURATION_MS);
  };

  return {
    handleEvent,
    closeAll: () => {
      generation += 1;
      closeAll();
    },
    isShowing: () => windows.length > 0,
    takeRecentlyClosed: () => {
      const recent = closedAt !== null && now() - closedAt <= IDENTIFY_QUIT_GUARD_MS;
      closedAt = null;
      return recent;
    }
  };
};

/**
 * Whether Electron's "all windows closed" should quit the app. The cards closing is not a
 * reason: with the tray icon the app keeps running without any window.
 */
export const shouldQuitWhenAllWindowsClosed = (options: {
  platform: NodeJS.Platform;
  cardsJustClosed: boolean;
}): boolean => options.platform !== 'darwin' && !options.cardsJustClosed;
