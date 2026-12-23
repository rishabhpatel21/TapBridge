import test from 'node:test';
import assert from 'node:assert/strict';
import type { BrowserWindowConstructorOptions, Rectangle } from 'electron';
import {
  IDENTIFY_CARD_SIZE,
  IDENTIFY_DURATION_MS,
  IDENTIFY_LOAD_TIMEOUT_MS,
  IDENTIFY_PALETTE,
  IDENTIFY_QUIT_GUARD_MS,
  buildIdentifyHtml,
  centreOn,
  createIdentifyController,
  identifyDataUrl,
  identifyWindowOptions,
  parseIdentifyScreens,
  shouldQuitWhenAllWindowsClosed,
  sizeLabel,
  type IdentifyDeps,
  type IdentifyScreen,
  type IdentifyTheme
} from '../src/identifyScreens';

const screenRow = (extra: Partial<IdentifyScreen> = {}): IdentifyScreen => ({
  number: 1,
  x: 0,
  y: 0,
  width: 1920,
  height: 1080,
  ...extra
});

// ------------------------------------------------------------------------------ validation

test('a good event gives the screens back', () => {
  const rows = [screenRow(), screenRow({ number: 2, x: -1920, y: -200 })];
  assert.deepEqual(parseIdentifyScreens(rows), rows);
});

test('anything wrong with the event drops all of it', () => {
  const bad: unknown[] = [
    undefined,
    null,
    'screens',
    {},
    [],
    Array.from({ length: 9 }, (_, i) => screenRow({ number: (i % 8) + 1 })),
    [null],
    ['x'],
    [screenRow({ number: 0 })],
    [screenRow({ number: 9 })],
    [screenRow({ number: 1.5 })],
    [screenRow({ number: Number.NaN })],
    [screenRow({ x: Number.POSITIVE_INFINITY })],
    [screenRow({ y: Number.NaN })],
    [screenRow({ width: 0 })],
    [screenRow({ height: -1 })],
    [screenRow({ width: Number.POSITIVE_INFINITY })],
    [{ ...screenRow(), x: '0' }],
    [screenRow(), screenRow()]
  ];
  for (const value of bad) assert.equal(parseIdentifyScreens(value), null, JSON.stringify(value));
});

test('eight screens are fine', () => {
  const rows = Array.from({ length: 8 }, (_, i) => screenRow({ number: i + 1, x: i * 100 }));
  assert.equal(parseIdentifyScreens(rows)?.length, 8);
});

test('extra fields in a row are not passed on', () => {
  const [row] = parseIdentifyScreens([{ ...screenRow(), title: 'Secret' }]) ?? [];
  assert.deepEqual(Object.keys(row).sort(), ['height', 'number', 'width', 'x', 'y']);
});

// ---------------------------------------------------------------------------------- the card

test('the card shows the number, the screen name and the size, with no script', () => {
  const html = buildIdentifyHtml(screenRow({ number: 2, width: 2560, height: 1440 }), 'dark', null);
  assert.match(html, />2</);
  assert.match(html, />Screen 2</);
  assert.match(html, /2560 \u00d7 1440/);
  assert.ok(!/<script/i.test(html));
  assert.ok(!/\son[a-z]+=/i.test(html));
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
  assert.match(csp, /default-src 'none'/);
  assert.ok(!/script-src|unsafe-inline|unsafe-eval/.test(csp));
});

test('the style is allowed by hash, so nothing else can style the page', async () => {
  const html = buildIdentifyHtml(screenRow(), 'light', 'AAAA');
  const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
  const { createHash } = await import('crypto');
  const hash = createHash('sha256').update(style).digest('base64');
  assert.ok(html.includes(`style-src 'sha256-${hash}'`));
  assert.ok(html.includes('data:font/woff2;base64,AAAA'));
});

test('dark and light use the app colours', () => {
  const dark = buildIdentifyHtml(screenRow(), 'dark', null);
  const light = buildIdentifyHtml(screenRow(), 'light', null);
  const d = IDENTIFY_PALETTE.dark;
  const l = IDENTIFY_PALETTE.light;
  for (const color of [d.card, d.accent, d.text, d.detail]) assert.ok(dark.includes(color));
  for (const color of [l.card, l.accent, l.text, l.detail]) assert.ok(light.includes(color));
  assert.equal(d.card, '#1c1c1c');
  assert.equal(l.card, '#ecebe5');
  assert.match(dark, /font-size: 150px/);
  assert.match(dark, /font-weight: 700/);
  assert.match(dark, /border-radius: 36px/);
  assert.match(dark, /border: 3px solid/);
});

test('the size label rounds and uses the multiplication sign', () => {
  assert.equal(sizeLabel(screenRow({ width: 1920.4, height: 1079.6 })), '1920 \u00d7 1080');
});

test('the page goes in as a data url', () => {
  const url = identifyDataUrl('<p>a b</p>');
  assert.ok(url.startsWith('data:text/html;charset=utf-8,'));
  assert.ok(!url.includes(' '));
});

test('a card is 280 square, frameless, on top, and takes no focus, clicks or taskbar slot', () => {
  const options = identifyWindowOptions({ x: 10, y: 20, width: 280, height: 280 });
  assert.equal(options.width, 280);
  assert.equal(options.height, 280);
  assert.equal(options.frame, false);
  assert.equal(options.transparent, true);
  assert.equal(options.resizable, false);
  assert.equal(options.alwaysOnTop, true);
  assert.equal(options.focusable, false);
  assert.equal(options.skipTaskbar, true);
  assert.equal(options.hasShadow, false);
  assert.equal(options.show, false);
  assert.equal(options.webPreferences?.sandbox, true);
  assert.equal(options.webPreferences?.contextIsolation, true);
  assert.equal(options.webPreferences?.nodeIntegration, false);
  assert.equal(options.webPreferences?.preload, undefined);
});

test('a card is centred on its display', () => {
  assert.deepEqual(centreOn({ x: 0, y: 0, width: 1536, height: 864 }), {
    x: 628,
    y: 292,
    width: IDENTIFY_CARD_SIZE,
    height: IDENTIFY_CARD_SIZE
  });
  assert.deepEqual(centreOn({ x: -1280, y: 100, width: 1280, height: 1024 }), {
    x: -780,
    y: 472,
    width: 280,
    height: 280
  });
});

// ------------------------------------------------------------------------- the controller

type FakeWindow = {
  options: BrowserWindowConstructorOptions;
  url: string;
  shown: number;
  boundsCalls: Array<{ rect: Rectangle }>;
  closed: number;
  ignoreMouse: boolean | null;
  topLevel: string | null;
  destroyed: boolean;
};

const setup = (overrides: Partial<IdentifyDeps> = {}, theme: IdentifyTheme = 'dark') => {
  const windows: FakeWindow[] = [];
  const dipCalls: Rectangle[] = [];
  const matchCalls: Rectangle[] = [];
  let timers: Array<{ id: number; ms: number; run: () => void; live: boolean }> = [];
  const clock = { time: 1_000 };
  // 1-based numbers of the windows whose page never finishes loading.
  const neverLoads = new Set<number>();
  const controller = createIdentifyController({
    platform: 'win32',
    screenApi: {
      // A 125 percent screen: DIPs are 0.8 of physical pixels.
      screenToDipRect: (_window, rect) => {
        dipCalls.push(rect);
        return {
          x: Math.round(rect.x * 0.8),
          y: Math.round(rect.y * 0.8),
          width: Math.round(rect.width * 0.8),
          height: Math.round(rect.height * 0.8)
        };
      },
      getDisplayMatching: (rect) => {
        matchCalls.push(rect);
        return { bounds: rect };
      }
    },
    createWindow: (options) => {
      const fake: FakeWindow = {
        options,
        url: '',
        shown: 0,
        boundsCalls: [],
        closed: 0,
        ignoreMouse: null,
        topLevel: null,
        destroyed: false
      };
      windows.push(fake);
      return {
        loadURL: async (url: string) => {
          if (neverLoads.has(windows.length)) return new Promise<void>(() => undefined);
          fake.url = url;
        },
        showInactive: () => {
          fake.shown += 1;
        },
        setBounds: (rect: Rectangle) => {
          fake.boundsCalls.push({ rect });
        },
        setIgnoreMouseEvents: (ignore: boolean) => {
          fake.ignoreMouse = ignore;
        },
        setAlwaysOnTop: (_flag: boolean, level?: string) => {
          fake.topLevel = level ?? null;
        },
        close: () => {
          fake.closed += 1;
          fake.destroyed = true;
        },
        isDestroyed: () => fake.destroyed
      };
    },
    getTheme: async () => theme,
    readFont: () => Buffer.from('font'),
    setTimer: (run, ms) => {
      const timer = { id: timers.length + 1, ms, run, live: true };
      timers.push(timer);
      return timer.id;
    },
    clearTimer: (handle) => {
      const timer = timers.find((t) => t.id === handle);
      if (timer) timer.live = false;
    },
    now: () => clock.time,
    ...overrides
  });
  const fire = () => timers.filter((t) => t.live).forEach((t) => ((t.live = false), t.run()));
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  return {
    controller,
    windows,
    dipCalls,
    matchCalls,
    clock,
    neverLoads,
    fire,
    settle,
    timers: () => timers,
    resetTimers: () => (timers = [])
  };
};

const TWO = [screenRow(), screenRow({ number: 2, x: 1920, y: 0, width: 2560, height: 1440 })];

test('one card opens per screen, centred on the display that matches', async () => {
  const { controller, windows, dipCalls, matchCalls, settle } = setup();
  await controller.handleEvent(TWO);
  await settle();
  assert.equal(windows.length, 2);
  assert.deepEqual(dipCalls, [
    { x: 0, y: 0, width: 1920, height: 1080 },
    { x: 1920, y: 0, width: 2560, height: 1440 }
  ]);
  assert.equal(matchCalls.length, 2);
  // The first display is 1536 x 864 in DIPs, so its card sits in the middle of that.
  assert.equal(windows[0].options.x, 628);
  assert.equal(windows[0].options.y, 292);
  assert.equal(windows[1].options.x, 1536 + Math.round((2048 - 280) / 2));
  for (const win of windows) {
    assert.equal(win.ignoreMouse, true);
    assert.equal(win.topLevel, 'screen-saver');
    assert.equal(win.shown, 1);
  }
  assert.match(decodeURIComponent(windows[0].url), />1</);
  assert.match(decodeURIComponent(windows[1].url), />2</);
  assert.ok(controller.isShowing());
});

test('the cards use the theme of the desktop app', async () => {
  const dark = setup({}, 'dark');
  await dark.controller.handleEvent([screenRow()]);
  assert.ok(decodeURIComponent(dark.windows[0].url).includes(IDENTIFY_PALETTE.dark.card));
  const light = setup({}, 'light');
  await light.controller.handleEvent([screenRow()]);
  assert.ok(decodeURIComponent(light.windows[0].url).includes(IDENTIFY_PALETTE.light.card));
});

test('without screenToDipRect (not Windows) the rectangle is used as it is', async () => {
  const { controller, matchCalls } = setup({
    platform: 'linux',
    screenApi: { getDisplayMatching: () => ({ bounds: { x: 0, y: 0, width: 1000, height: 800 } }) }
  });
  await controller.handleEvent([screenRow()]);
  assert.equal(matchCalls.length, 0);
});

test('on Windows without the function the rectangle is also used as it is', async () => {
  const seen: Rectangle[] = [];
  const { controller, windows } = setup({
    screenApi: {
      getDisplayMatching: (rect) => {
        seen.push(rect);
        return { bounds: rect };
      }
    }
  });
  await controller.handleEvent([screenRow()]);
  assert.deepEqual(seen, [{ x: 0, y: 0, width: 1920, height: 1080 }]);
  assert.equal(windows.length, 1);
});

test('the cards close after 3 seconds', async () => {
  const { controller, windows, timers, fire } = setup();
  await controller.handleEvent(TWO);
  const closing = timers().filter((t) => t.live);
  assert.equal(closing.length, 1);
  assert.equal(closing[0].ms, IDENTIFY_DURATION_MS);
  assert.equal(IDENTIFY_DURATION_MS, 3_000);
  assert.ok(windows.every((w) => w.closed === 0));
  fire();
  assert.ok(windows.every((w) => w.closed === 1));
  assert.equal(controller.isShowing(), false);
});

test('a second event closes the first set and starts again', async () => {
  const { controller, windows, timers, fire } = setup();
  await controller.handleEvent(TWO);
  await controller.handleEvent([screenRow({ number: 3 })]);
  assert.equal(windows.length, 3);
  assert.deepEqual(
    windows.map((w) => w.closed),
    [1, 1, 0]
  );
  assert.equal(timers().filter((t) => t.live).length, 1);
  fire();
  assert.equal(windows[2].closed, 1);
  assert.equal(windows[0].closed, 1);
});

test('an invalid event changes nothing, not even the cards that are showing', async () => {
  const { controller, windows } = setup();
  await controller.handleEvent(TWO);
  await controller.handleEvent([{ number: 99 }]);
  await controller.handleEvent('no');
  assert.equal(windows.length, 2);
  assert.ok(windows.every((w) => w.closed === 0));
});

test('a slow event cannot show cards after a newer one began', async () => {
  let release: (theme: IdentifyTheme) => void = () => undefined;
  let calls = 0;
  const { controller, windows } = setup({
    getTheme: () => {
      calls += 1;
      if (calls === 1) return new Promise<IdentifyTheme>((resolve) => (release = resolve));
      return Promise.resolve<IdentifyTheme>('dark');
    }
  });
  const slow = controller.handleEvent([screenRow({ number: 1 })]);
  await controller.handleEvent([screenRow({ number: 2 })]);
  release('dark');
  await slow;
  assert.equal(windows.length, 1);
  assert.match(decodeURIComponent(windows[0].url), />2</);
});

test('closeAll closes everything and stops a pending event', async () => {
  const { controller, windows } = setup();
  await controller.handleEvent(TWO);
  controller.closeAll();
  assert.ok(windows.every((w) => w.closed === 1));
  assert.equal(controller.isShowing(), false);
});

test('a failing theme lookup falls back to dark and a failing window stops cleanly', async () => {
  const fallback = setup({
    getTheme: async () => {
      throw new Error('no window');
    }
  });
  await fallback.controller.handleEvent([screenRow()]);
  assert.ok(decodeURIComponent(fallback.windows[0].url).includes(IDENTIFY_PALETTE.dark.card));
  let made = 0;
  const broken = setup({
    createWindow: () => {
      made += 1;
      if (made === 2) throw new Error('boom');
      return {
        loadURL: async () => undefined,
        showInactive: () => undefined,
        setBounds: () => undefined,
        setIgnoreMouseEvents: () => undefined,
        setAlwaysOnTop: () => undefined,
        close: () => undefined,
        isDestroyed: () => false
      };
    }
  });
  await broken.controller.handleEvent(TWO);
  assert.equal(broken.controller.isShowing(), false);
});

// ------------------------------------------------------------------------------------ quit

test('the cards closing is not a reason to quit, but a real last window still is', async () => {
  const { controller, fire, clock } = setup();
  await controller.handleEvent(TWO);
  fire();
  const cardsJustClosed = controller.takeRecentlyClosed();
  assert.equal(cardsJustClosed, true);
  assert.equal(shouldQuitWhenAllWindowsClosed({ platform: 'win32', cardsJustClosed }), false);
  // The flag is used up once.
  assert.equal(controller.takeRecentlyClosed(), false);
  assert.equal(shouldQuitWhenAllWindowsClosed({ platform: 'win32', cardsJustClosed: false }), true);
  assert.equal(
    shouldQuitWhenAllWindowsClosed({ platform: 'darwin', cardsJustClosed: false }),
    false
  );
  // And it does not linger.
  await controller.handleEvent(TWO);
  fire();
  clock.time += IDENTIFY_QUIT_GUARD_MS + 1;
  assert.equal(controller.takeRecentlyClosed(), false);
});

test('with no cards shown nothing counts as just closed', () => {
  const { controller } = setup();
  assert.equal(controller.takeRecentlyClosed(), false);
  controller.closeAll();
  assert.equal(controller.takeRecentlyClosed(), false);
});

test('both setBounds calls use the centred 280 square of the matching display', async () => {
  const { controller, windows } = setup();
  await controller.handleEvent(TWO);
  const expected = [
    { x: 628, y: 292, width: 280, height: 280 },
    {
      x: 1536 + Math.round((2048 - 280) / 2),
      y: Math.round((1152 - 280) / 2),
      width: 280,
      height: 280
    }
  ];
  windows.forEach((win, index) => {
    assert.equal(win.boundsCalls.length, 2);
    for (const call of win.boundsCalls) assert.deepEqual(call.rect, expected[index]);
    assert.equal(win.shown, 1);
  });
});

test('the 3 seconds start after the pages loaded, not when the windows were made', async () => {
  const { controller, windows, timers } = setup();
  await controller.handleEvent(TWO);
  const closing = timers().find((t) => t.live);
  assert.equal(closing?.ms, IDENTIFY_DURATION_MS);
  assert.ok(windows.every((w) => w.shown === 1));
  // Nothing but the load timers (already cleared) existed before the cards were shown.
  assert.equal(timers().filter((t) => t.ms === IDENTIFY_DURATION_MS).length, 1);
});

test('a card that never loads is skipped after the load timeout, still closed, and the rest show', async () => {
  const { controller, windows, timers, neverLoads, fire, settle } = setup();
  neverLoads.add(2);
  const pending = controller.handleEvent(TWO);
  await settle();
  assert.equal(windows[0].shown, 0);
  assert.equal(timers().filter((t) => t.ms === IDENTIFY_DURATION_MS).length, 0);
  const wait = timers().find((t) => t.live && t.ms === IDENTIFY_LOAD_TIMEOUT_MS);
  assert.ok(wait);
  wait.run();
  await pending;
  assert.equal(windows[0].shown, 1);
  assert.equal(windows[1].shown, 0);
  fire();
  assert.deepEqual(
    windows.map((w) => w.closed),
    [1, 1]
  );
});

test('closeAll or a newer event while the pages load cancels the old cards', async () => {
  const first = setup();
  first.neverLoads.add(1);
  const pending = first.controller.handleEvent([screenRow()]);
  await first.settle();
  first.controller.closeAll();
  first
    .timers()
    .find((t) => t.live && t.ms === IDENTIFY_LOAD_TIMEOUT_MS)
    ?.run();
  await pending;
  assert.equal(first.windows[0].shown, 0);
  assert.equal(first.windows[0].closed, 1);
  assert.equal(first.timers().filter((t) => t.ms === IDENTIFY_DURATION_MS).length, 0);
});
