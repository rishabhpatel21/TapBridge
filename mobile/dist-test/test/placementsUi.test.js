"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const placements_1 = require("../src/services/placements");
const scenes_1 = require("../src/services/scenes");
const screens_1 = require("../src/services/screens");
const A = 'scr:0123456789abcdef';
const B = 'scr:fedcba9876543210';
const screen = (id, number, extra = {}) => ({
    id,
    number,
    main: number === 1,
    x: (number - 1) * 1920,
    y: 0,
    width: 1920,
    height: 1080,
    ...extra
});
(0, node_test_1.default)('strip hint and label texts', () => {
    strict_1.default.equal((0, placements_1.stripHint)(true, false), 'Tap to pick\na screen');
    strict_1.default.equal((0, placements_1.stripHint)(true, true), placements_1.HINT_DRAG);
    strict_1.default.equal((0, placements_1.stripHint)(false, false), placements_1.HINT_DRAG);
    strict_1.default.equal(placements_1.HINT_PICK, 'Tap to pick\na screen');
    strict_1.default.equal((0, placements_1.stripLabel)('Discord', 1, 4, 2), 'Discord, step 2 of 4, opens on Screen 2');
    strict_1.default.equal((0, placements_1.stripLabel)('Discord', 1, 4, null), 'Discord, step 2 of 4');
});
(0, node_test_1.default)('picker texts: title, button label, caption and start values', () => {
    strict_1.default.equal((0, placements_1.pickerTitle)('Discord'), 'Discord opens on');
    strict_1.default.equal((0, placements_1.screenButtonLabel)(screen(A, 1)), 'Screen 1, 1920 \u00d7 1080, main screen');
    strict_1.default.equal((0, placements_1.screenButtonLabel)(screen(B, 2)), 'Screen 2, 1920 \u00d7 1080');
    strict_1.default.equal((0, placements_1.mapCaption)({ main: true }, ['OBS']), 'MAIN');
    strict_1.default.equal((0, placements_1.mapCaption)({ main: false }, ['OBS Studio', 'x']), 'OBS STUDIO');
    strict_1.default.equal((0, placements_1.mapCaption)({ main: false }, ['A very long name'], 8), 'A VERY \u2026'.toUpperCase());
    strict_1.default.equal((0, placements_1.mapCaption)({ main: false }, []), '');
    const screens = [screen(B, 2), screen(A, 1)];
    strict_1.default.deepEqual((0, placements_1.pickerStart)(undefined, screens), { screenId: A, layout: 'keep' });
    strict_1.default.equal((0, placements_1.pickerStart)(undefined, []), null);
    strict_1.default.deepEqual((0, placements_1.pickerStart)({ screenId: B, layout: 'right', number: 2, width: 1, height: 1 }, screens), { screenId: B, layout: 'right' });
});
(0, node_test_1.default)('a placement is built with the screen number and size of now, for a connected or missing screen', () => {
    const connected = [screen(A, 1), screen(B, 2, { width: 2560, height: 1440 })];
    strict_1.default.deepEqual((0, placements_1.buildPlacement)(B, 'left', connected, []), {
        screenId: B,
        layout: 'left',
        number: 2,
        width: 2560,
        height: 1440
    });
    const gone = [{ id: 'scr:aaaaaaaaaaaaaaaa', number: 3, width: 1080, height: 1920 }];
    strict_1.default.equal((0, placements_1.buildPlacement)('scr:aaaaaaaaaaaaaaaa', 'full', connected, gone)?.number, 3);
    strict_1.default.equal((0, placements_1.buildPlacement)('scr:bbbbbbbbbbbbbbbb', 'full', connected, gone), null);
});
(0, node_test_1.default)('the other apps on a screen are named in strip order, without the app being edited', () => {
    const placements = {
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
    const map = (0, placements_1.otherAppsByScreen)(placements, 'pc', order, 'a');
    strict_1.default.deepEqual(map.get(B), ['Beta']);
    strict_1.default.deepEqual(map.get(A), ['Gamma']);
});
(0, node_test_1.default)('missing notice texts for one app, several apps, and several screens', () => {
    const one = [{ id: B, number: 3, width: 1, height: 1 }];
    strict_1.default.deepEqual((0, placements_1.missingNotice)(one, new Map([[B, ['OBS Studio']]]), 1), {
        title: "Screen 3 isn't connected",
        text: 'OBS Studio will open on Screen 1 until it is back.'
    });
    strict_1.default.equal((0, placements_1.missingNotice)(one, new Map([[B, ['OBS Studio', 'a', 'b']]]), 1)?.text, 'OBS Studio and 2 more will open on Screen 1 until it is back.');
    const two = [...one, { id: A, number: 4, width: 1, height: 1 }];
    strict_1.default.deepEqual((0, placements_1.missingNotice)(two, new Map(), 1), {
        title: "Screens 3 and 4 aren't connected",
        text: 'Their apps will open on Screen 1 until they are back.'
    });
    strict_1.default.equal((0, placements_1.missingNotice)([], new Map(), 1), null);
});
(0, node_test_1.default)('missing row, subtitle and button texts', () => {
    const m = { id: B, number: 3, width: 1080, height: 1920 };
    strict_1.default.equal((0, placements_1.missingRowTitle)(m), 'Screen 3');
    strict_1.default.equal((0, placements_1.missingRowDetail)(m), 'Not connected \u00b7 last seen 1080 \u00d7 1920');
    strict_1.default.equal((0, placements_1.missingSubtitle)(2, 3), '2 of 3 screens connected');
    strict_1.default.equal((0, screens_1.showScreensButtonOrMissing)({ close: false, screens: true }, [screen(A, 1)], 0), false);
    strict_1.default.equal((0, screens_1.showScreensButtonOrMissing)({ close: false, screens: true }, [screen(A, 1)], 1), true);
    strict_1.default.equal((0, screens_1.showScreensButtonOrMissing)({ close: false, screens: true }, [screen(A, 1), screen(B, 2)], 0), true);
    strict_1.default.equal((0, screens_1.showScreensButtonOrMissing)(null, [screen(A, 1), screen(B, 2)], 1), false);
});
(0, node_test_1.default)('app names on missing screens come from every scene, once each', () => {
    const scenes = [
        {
            placements: {
                pc: { a: { screenId: B, layout: 'keep', number: 3, width: 1, height: 1 } }
            }
        },
        {
            placements: {
                pc: { a: { screenId: B, layout: 'left', number: 3, width: 1, height: 1 } }
            }
        }
    ];
    const result = (0, placements_1.appNamesOnMissing)(scenes, 'pc', [{ id: B, number: 3, width: 1, height: 1 }], (id) => (id === 'a' ? 'OBS' : undefined));
    strict_1.default.deepEqual(result.get(B), ['OBS']);
});
(0, node_test_1.default)('the map with missing screens stays inside its box for 1, 2, 3 and 8 screens', () => {
    for (const count of [1, 2, 3, 8]) {
        const connected = Array.from({ length: count }, (_, i) => screen(`scr:${String(i).padStart(16, '0')}`, i + 1));
        const missing = [{ id: 'scr:ffffffffffffffff', number: count + 1, width: 1080, height: 1920 }];
        const rects = (0, screens_1.fitScreensWithMissing)(connected, missing, 300, 120);
        strict_1.default.equal(rects.length, count + 1);
        for (const r of rects) {
            strict_1.default.ok(r.left >= -0.001 && r.top >= -0.001, `${count} ${JSON.stringify(r)}`);
            strict_1.default.ok(r.left + r.width <= 300.001 && r.top + r.height <= 120.001, `${count}`);
        }
        const last = rects[rects.length - 1];
        strict_1.default.ok(rects.slice(0, -1).every((r) => r.left < last.left), 'missing is at the right end');
    }
    strict_1.default.equal((0, screens_1.fitScreensWithMissing)([screen(A, 1)], [], 300, 120).length, 1);
});
(0, node_test_1.default)('a scene run only waits for the apps that were sent with a place', () => {
    const placed = { screenId: B, layout: 'left', number: 3, width: 1, height: 1 };
    const placements = {
        pc: { a: placed, b: { ...placed, screenId: A, number: 1 } }
    };
    const connected = [screen(A, 1)];
    const missing = [{ id: B, number: 3, width: 1, height: 1 }];
    const order = [
        { id: 'a', name: 'Alpha' },
        { id: 'b', name: 'Beta' },
        { id: 'c', name: 'Gamma' }
    ];
    const entries = (0, placements_1.placeRunEntries)(placements, 'pc', order, { move: true }, connected, missing);
    strict_1.default.deepEqual([...entries.keys()], ['a', 'b']);
    strict_1.default.equal(entries.get('a')?.missingNumber, 3);
    strict_1.default.equal(entries.get('b')?.missingNumber, null);
    const off = (0, placements_1.placeRunEntries)(placements, 'pc', order, {}, connected, missing);
    strict_1.default.equal(off.size, 0);
    strict_1.default.equal((0, placements_1.placeRunEntries)(placements, 'other', order, { move: false }, connected, missing).size, 0);
});
(0, node_test_1.default)('refreshing every scene gives one new list, or the same list when nothing changed', () => {
    const placement = (screenId, number) => ({
        screenId,
        layout: 'keep',
        number,
        width: 1920,
        height: 1080
    });
    const scenes = [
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
    const next = (0, scenes_1.refreshScenesPlacements)(scenes, 'pc', listed);
    strict_1.default.notEqual(next, scenes);
    strict_1.default.equal(next[0].placements?.pc.a.number, 1);
    strict_1.default.equal(next[1].placements?.pc.b.number, 2);
    strict_1.default.equal(next[2], scenes[2]);
    strict_1.default.equal((0, scenes_1.refreshScenesPlacements)(next, 'pc', listed), next);
    strict_1.default.equal((0, scenes_1.refreshScenesPlacements)(scenes, 'other', listed), scenes);
});
(0, node_test_1.default)('map captions are left away when the screen box is too small for them', () => {
    strict_1.default.equal((0, placements_1.captionFits)('notFound', 60, 50), true);
    strict_1.default.equal((0, placements_1.captionFits)('notFound', 45, 50), false);
    strict_1.default.equal((0, placements_1.captionFits)('caption', 34, 50), true);
    strict_1.default.equal((0, placements_1.captionFits)('caption', 33, 50), false);
    strict_1.default.equal((0, placements_1.captionFits)('caption', 80, 37), false, 'number and text would overlap');
    strict_1.default.equal((0, placements_1.captionFits)('notFound', 80, 38), true);
});
(0, node_test_1.default)('the two-line strip hint shows with 4 apps on a 342 wide strip and not with 5', () => {
    const layout = (count) => ({
        stripWidth: 342,
        count,
        iconSize: 40,
        separator: 20,
        edgePadding: 16,
        hintWidth: placements_1.STRIP_HINT_WIDTH_PX
    });
    strict_1.default.equal((0, scenes_1.fitsDragHint)(layout(4)), true);
    strict_1.default.equal((0, scenes_1.fitsDragHint)(layout(5)), false);
});
(0, node_test_1.default)('the picker map takes what is left in a short landscape dialog, at least 60', () => {
    strict_1.default.equal((0, placements_1.pickerMapHeight)(true, 358), 120);
    strict_1.default.equal((0, placements_1.pickerMapHeight)(true, 288), 76);
    strict_1.default.equal((0, placements_1.pickerMapHeight)(true, 150), 60);
    strict_1.default.equal((0, placements_1.pickerMapHeight)(false, 100), 160);
});
(0, node_test_1.default)('on tablets the picker map is taller, and still shrinks to fit a short dialog', () => {
    strict_1.default.equal((0, placements_1.pickerMapHeight)(false, 1000, true), 240);
    strict_1.default.equal((0, placements_1.pickerMapHeight)(true, 770, true), 200);
    strict_1.default.equal((0, placements_1.pickerMapHeight)(true, 360, true), 148);
    strict_1.default.equal((0, placements_1.pickerMapHeight)(true, 150, true), 60);
    // Phones are unchanged by the new argument.
    strict_1.default.equal((0, placements_1.pickerMapHeight)(false, 100), 160);
    strict_1.default.equal((0, placements_1.pickerMapHeight)(true, 358), 120);
    strict_1.default.equal((0, placements_1.pickerMapHeight)(true, 358, false), 120);
});
(0, node_test_1.default)('a bad dialog height gives the design height instead of NaN', () => {
    strict_1.default.equal((0, placements_1.pickerMapHeight)(true, Number.NaN, true), 200);
    strict_1.default.equal((0, placements_1.pickerMapHeight)(true, Number.NaN), 120);
});
