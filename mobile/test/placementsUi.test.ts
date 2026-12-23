import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HINT_DRAG,
  HINT_PICK,
  appNamesOnMissing,
  STRIP_HINT_WIDTH_PX,
  buildPlacement,
  pickerMapHeight,
  captionFits,
  mapCaption,
  missingNotice,
  missingRowDetail,
  missingRowTitle,
  missingSubtitle,
  otherAppsByScreen,
  pickerStart,
  pickerTitle,
  placeRunEntries,
  screenButtonLabel,
  stripHint,
  stripLabel,
  type ScenePlacements
} from '../src/services/placements';
import { fitsDragHint, refreshScenesPlacements, type Scene } from '../src/services/scenes';
import { fitScreensWithMissing, showScreensButtonOrMissing } from '../src/services/screens';
import type { Screen } from '../src/types/ws';

const A = 'scr:0123456789abcdef';
const B = 'scr:fedcba9876543210';
const screen = (id: string, number: number, extra: Partial<Screen> = {}): Screen => ({
  id,
  number,
  main: number === 1,
  x: (number - 1) * 1920,
  y: 0,
  width: 1920,
  height: 1080,
  ...extra
});

test('strip hint and label texts', () => {
  assert.equal(stripHint(true, false), 'Tap to pick\na screen');
  assert.equal(stripHint(true, true), HINT_DRAG);
  assert.equal(stripHint(false, false), HINT_DRAG);
  assert.equal(HINT_PICK, 'Tap to pick\na screen');
  assert.equal(stripLabel('Discord', 1, 4, 2), 'Discord, step 2 of 4, opens on Screen 2');
  assert.equal(stripLabel('Discord', 1, 4, null), 'Discord, step 2 of 4');
});

test('picker texts: title, button label, caption and start values', () => {
  assert.equal(pickerTitle('Discord'), 'Discord opens on');
  assert.equal(screenButtonLabel(screen(A, 1)), 'Screen 1, 1920 \u00d7 1080, main screen');
  assert.equal(screenButtonLabel(screen(B, 2)), 'Screen 2, 1920 \u00d7 1080');
  assert.equal(mapCaption({ main: true }, ['OBS']), 'MAIN');
  assert.equal(mapCaption({ main: false }, ['OBS Studio', 'x']), 'OBS STUDIO');
  assert.equal(mapCaption({ main: false }, ['A very long name'], 8), 'A VERY \u2026'.toUpperCase());
  assert.equal(mapCaption({ main: false }, []), '');
  const screens = [screen(B, 2), screen(A, 1)];
  assert.deepEqual(pickerStart(undefined, screens), { screenId: A, layout: 'keep' });
  assert.equal(pickerStart(undefined, []), null);
  assert.deepEqual(
    pickerStart({ screenId: B, layout: 'right', number: 2, width: 1, height: 1 }, screens),
    { screenId: B, layout: 'right' }
  );
});

test('a placement is built with the screen number and size of now, for a connected or missing screen', () => {
  const connected = [screen(A, 1), screen(B, 2, { width: 2560, height: 1440 })];
  assert.deepEqual(buildPlacement(B, 'left', connected, []), {
    screenId: B,
    layout: 'left',
    number: 2,
    width: 2560,
    height: 1440
  });
  const gone = [{ id: 'scr:aaaaaaaaaaaaaaaa', number: 3, width: 1080, height: 1920 }];
  assert.equal(buildPlacement('scr:aaaaaaaaaaaaaaaa', 'full', connected, gone)?.number, 3);
  assert.equal(buildPlacement('scr:bbbbbbbbbbbbbbbb', 'full', connected, gone), null);
});

test('the other apps on a screen are named in strip order, without the app being edited', () => {
  const placements: ScenePlacements = {
    pc: {
      a: { screenId: B, layout: 'keep', number: 2, width: 1, height: 1 },
      b: { screenId: B, layout: 'keep', number: 2, width: 1, height: 1 },
      c: { screenId: A, layout: 'keep', number: 1, width: 1, height: 1 }
    }
  };
  const order = [
    { id: 'a', name: 'Alpha' },
    { id: 'b', name: 'Beta' },
    { id: 'c', name: 'Gamma' }
  ];
  const map = otherAppsByScreen(placements, 'pc', order, 'a');
  assert.deepEqual(map.get(B), ['Beta']);
  assert.deepEqual(map.get(A), ['Gamma']);
});

test('missing notice texts for one app, several apps, and several screens', () => {
  const one = [{ id: B, number: 3, width: 1, height: 1 }];
  assert.deepEqual(missingNotice(one, new Map([[B, ['OBS Studio']]]), 1), {
    title: "Screen 3 isn't connected",
    text: 'OBS Studio will open on Screen 1 until it is back.'
  });
  assert.equal(
    missingNotice(one, new Map([[B, ['OBS Studio', 'a', 'b']]]), 1)?.text,
    'OBS Studio and 2 more will open on Screen 1 until it is back.'
  );
  const two = [...one, { id: A, number: 4, width: 1, height: 1 }];
  assert.deepEqual(missingNotice(two, new Map(), 1), {
    title: "Screens 3 and 4 aren't connected",
    text: 'Their apps will open on Screen 1 until they are back.'
  });
  assert.equal(missingNotice([], new Map(), 1), null);
});

test('missing row, subtitle and button texts', () => {
  const m = { id: B, number: 3, width: 1080, height: 1920 };
  assert.equal(missingRowTitle(m), 'Screen 3');
  assert.equal(missingRowDetail(m), 'Not connected \u00b7 last seen 1080 \u00d7 1920');
  assert.equal(missingSubtitle(2, 3), '2 of 3 screens connected');
  assert.equal(
    showScreensButtonOrMissing({ close: false, screens: true }, [screen(A, 1)], 0),
    false
  );
  assert.equal(
    showScreensButtonOrMissing({ close: false, screens: true }, [screen(A, 1)], 1),
    true
  );
  assert.equal(
    showScreensButtonOrMissing({ close: false, screens: true }, [screen(A, 1), screen(B, 2)], 0),
    true
  );
  assert.equal(showScreensButtonOrMissing(null, [screen(A, 1), screen(B, 2)], 1), false);
});

test('app names on missing screens come from every scene, once each', () => {
  const scenes = [
    {
      placements: {
        pc: { a: { screenId: B, layout: 'keep' as const, number: 3, width: 1, height: 1 } }
      }
    },
    {
      placements: {
        pc: { a: { screenId: B, layout: 'left' as const, number: 3, width: 1, height: 1 } }
      }
    }
  ];
  const result = appNamesOnMissing(
    scenes,
    'pc',
    [{ id: B, number: 3, width: 1, height: 1 }],
    (id) => (id === 'a' ? 'OBS' : undefined)
  );
  assert.deepEqual(result.get(B), ['OBS']);
});

test('the map with missing screens stays inside its box for 1, 2, 3 and 8 screens', () => {
  for (const count of [1, 2, 3, 8]) {
    const connected = Array.from({ length: count }, (_, i) =>
      screen(`scr:${String(i).padStart(16, '0')}`, i + 1)
    );
    const missing = [{ id: 'scr:ffffffffffffffff', number: count + 1, width: 1080, height: 1920 }];
    const rects = fitScreensWithMissing(connected, missing, 300, 120);
    assert.equal(rects.length, count + 1);
    for (const r of rects) {
      assert.ok(r.left >= -0.001 && r.top >= -0.001, `${count} ${JSON.stringify(r)}`);
      assert.ok(r.left + r.width <= 300.001 && r.top + r.height <= 120.001, `${count}`);
    }
    const last = rects[rects.length - 1];
    assert.ok(
      rects.slice(0, -1).every((r) => r.left < last.left),
      'missing is at the right end'
    );
  }
  assert.equal(fitScreensWithMissing([screen(A, 1)], [], 300, 120).length, 1);
});

test('a scene run only waits for the apps that were sent with a place', () => {
  const placed = { screenId: B, layout: 'left' as const, number: 3, width: 1, height: 1 };
  const placements: ScenePlacements = {
    pc: { a: placed, b: { ...placed, screenId: A, number: 1 } }
  };
  const connected = [screen(A, 1)];
  const missing = [{ id: B, number: 3, width: 1, height: 1 }];
  const order = [
    { id: 'a', name: 'Alpha' },
    { id: 'b', name: 'Beta' },
    { id: 'c', name: 'Gamma' }
  ];
  const entries = placeRunEntries(placements, 'pc', order, { move: true }, connected, missing);
  assert.deepEqual([...entries.keys()], ['a', 'b']);
  assert.equal(entries.get('a')?.missingNumber, 3);
  assert.equal(entries.get('b')?.missingNumber, null);
  const off = placeRunEntries(placements, 'pc', order, {}, connected, missing);
  assert.equal(off.size, 0);
  assert.equal(
    placeRunEntries(placements, 'other', order, { move: false }, connected, missing).size,
    0
  );
});

test('refreshing every scene gives one new list, or the same list when nothing changed', () => {
  const placement = (screenId: string, number: number) => ({
    screenId,
    layout: 'keep' as const,
    number,
    width: 1920,
    height: 1080
  });
  const scenes: Scene[] = [
    {
      id: 's1',
      name: 'One',
      itemIds: ['a'],
      delayMs: 0,
      placements: { pc: { a: placement(A, 2) } }
    },
    {
      id: 's2',
      name: 'Two',
      itemIds: ['b'],
      delayMs: 0,
      placements: { pc: { b: placement(B, 1) } }
    },
    { id: 's3', name: 'Three', itemIds: ['c'], delayMs: 0 }
  ];
  const listed = [screen(A, 1), screen(B, 2)];
  const next = refreshScenesPlacements(scenes, 'pc', listed);
  assert.notEqual(next, scenes);
  assert.equal(next[0].placements?.pc.a.number, 1);
  assert.equal(next[1].placements?.pc.b.number, 2);
  assert.equal(next[2], scenes[2]);
  assert.equal(refreshScenesPlacements(next, 'pc', listed), next);
  assert.equal(refreshScenesPlacements(scenes, 'other', listed), scenes);
});

test('map captions are left away when the screen box is too small for them', () => {
  assert.equal(captionFits('notFound', 60, 50), true);
  assert.equal(captionFits('notFound', 45, 50), false);
  assert.equal(captionFits('caption', 34, 50), true);
  assert.equal(captionFits('caption', 33, 50), false);
  assert.equal(captionFits('caption', 80, 37), false, 'number and text would overlap');
  assert.equal(captionFits('notFound', 80, 38), true);
});

test('the two-line strip hint shows with 4 apps on a 342 wide strip and not with 5', () => {
  const layout = (count: number) => ({
    stripWidth: 342,
    count,
    iconSize: 40,
    separator: 20,
    edgePadding: 16,
    hintWidth: STRIP_HINT_WIDTH_PX
  });
  assert.equal(fitsDragHint(layout(4)), true);
  assert.equal(fitsDragHint(layout(5)), false);
});

test('the picker map takes what is left in a short landscape dialog, at least 60', () => {
  assert.equal(pickerMapHeight(true, 358), 120);
  assert.equal(pickerMapHeight(true, 288), 76);
  assert.equal(pickerMapHeight(true, 150), 60);
  assert.equal(pickerMapHeight(false, 100), 160);
});

test('on tablets the picker map is taller, and still shrinks to fit a short dialog', () => {
  assert.equal(pickerMapHeight(false, 1000, true), 240);
  assert.equal(pickerMapHeight(true, 770, true), 200);
  assert.equal(pickerMapHeight(true, 360, true), 148);
  assert.equal(pickerMapHeight(true, 150, true), 60);
  // Phones are unchanged by the new argument.
  assert.equal(pickerMapHeight(false, 100), 160);
  assert.equal(pickerMapHeight(true, 358), 120);
  assert.equal(pickerMapHeight(true, 358, false), 120);
});

test('a bad dialog height gives the design height instead of NaN', () => {
  assert.equal(pickerMapHeight(true, Number.NaN, true), 200);
  assert.equal(pickerMapHeight(true, Number.NaN), 120);
});
