"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const screenLayout_1 = require("../src/services/screenLayout");
(0, node_test_1.default)('phones held upright are portrait and keep four columns', () => {
    strict_1.default.equal((0, screenLayout_1.isLandscape)(390, 844), false);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(390, 844), screenLayout_1.PORTRAIT_COLUMNS);
});
(0, node_test_1.default)('phones on their side are landscape with a wider grid', () => {
    strict_1.default.equal((0, screenLayout_1.isLandscape)(844, 390), true);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(844, 390), screenLayout_1.LANDSCAPE_COLUMNS);
});
(0, node_test_1.default)('small landscape screens drop columns but never below four', () => {
    strict_1.default.equal((0, screenLayout_1.gridColumns)(568, 320), 5);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(480, 320), screenLayout_1.PORTRAIT_COLUMNS);
});
(0, node_test_1.default)('near-square screens such as split windows count as portrait', () => {
    strict_1.default.equal((0, screenLayout_1.isLandscape)(600, 560), false);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(600, 560), screenLayout_1.PORTRAIT_COLUMNS);
});
(0, node_test_1.default)('zero or invalid sizes fall back to portrait', () => {
    strict_1.default.equal((0, screenLayout_1.isLandscape)(0, 0), false);
    strict_1.default.equal((0, screenLayout_1.screenLayout)(0, 800).landscape, false);
    strict_1.default.equal((0, screenLayout_1.screenLayout)(0, 800).columns, screenLayout_1.PORTRAIT_COLUMNS);
});
(0, node_test_1.default)('size class follows the shortest side, so rotating does not change it', () => {
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(390, 844), 'phone');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(844, 390), 'phone');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(820, 1180), 'tablet');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(1180, 820), 'tablet');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(800, 1280), 'tablet');
});
(0, node_test_1.default)('the tablet threshold is inclusive at 600dp', () => {
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(600, 960), 'tablet');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(599, 960), 'phone');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(960, 599), 'phone');
});
(0, node_test_1.default)('large phones and split windows stay phone class', () => {
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(932, 430), 'phone');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(430, 932), 'phone');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(500, 1180), 'phone');
});
(0, node_test_1.default)('zero, negative and non-finite sizes fall back to phone', () => {
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(0, 0), 'phone');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(0, 1180), 'phone');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(-820, 1180), 'phone');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(Number.NaN, 1180), 'phone');
    strict_1.default.equal((0, screenLayout_1.sizeClassOf)(Infinity, Infinity), 'phone');
    strict_1.default.equal((0, screenLayout_1.isLandscape)(Number.NaN, 800), false);
    strict_1.default.deepEqual((0, screenLayout_1.screenLayout)(0, 0).tablet, false);
});
(0, node_test_1.default)('tablet portrait uses six columns, tablet landscape eight', () => {
    strict_1.default.equal((0, screenLayout_1.gridColumns)(820, 1180), screenLayout_1.TABLET_PORTRAIT_COLUMNS);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(1180, 820), screenLayout_1.TABLET_LANDSCAPE_COLUMNS);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(800, 1280), 6);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(1280, 800), 8);
});
(0, node_test_1.default)('small tablets in landscape drop columns but never below six', () => {
    strict_1.default.equal((0, screenLayout_1.gridColumns)(960, 600), 7);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(900, 700), 7);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(800, 600), screenLayout_1.TABLET_PORTRAIT_COLUMNS);
});
(0, node_test_1.default)('near-square tablet windows count as portrait with six columns', () => {
    strict_1.default.equal((0, screenLayout_1.isLandscape)(820, 760), false);
    strict_1.default.equal((0, screenLayout_1.gridColumns)(820, 760), screenLayout_1.TABLET_PORTRAIT_COLUMNS);
});
(0, node_test_1.default)('phone layout values are unchanged', () => {
    strict_1.default.deepEqual((0, screenLayout_1.screenLayout)(390, 844), {
        landscape: false,
        columns: 4,
        sizeClass: 'phone',
        tablet: false,
        tileScale: 1,
        railWidth: screenLayout_1.NAV_RAIL_WIDTH,
        margin: 16,
        contentMaxWidth: Infinity,
        columnMaxWidth: Infinity
    });
    const side = (0, screenLayout_1.screenLayout)(844, 390);
    strict_1.default.equal(side.columns, 8);
    strict_1.default.equal(side.railWidth, screenLayout_1.NAV_RAIL_WIDTH);
    strict_1.default.equal(side.contentMaxWidth, screenLayout_1.LANDSCAPE_CONTENT_MAX_WIDTH);
});
(0, node_test_1.default)('single-column screens are capped at 720dp on tablets in both orientations', () => {
    strict_1.default.equal((0, screenLayout_1.screenLayout)(820, 1180).columnMaxWidth, screenLayout_1.TABLET_CONTENT_MAX_WIDTH);
    strict_1.default.equal((0, screenLayout_1.screenLayout)(1180, 820).columnMaxWidth, screenLayout_1.TABLET_CONTENT_MAX_WIDTH);
    strict_1.default.equal((0, screenLayout_1.screenLayout)(844, 390).columnMaxWidth, screenLayout_1.LANDSCAPE_CONTENT_MAX_WIDTH);
    strict_1.default.equal((0, screenLayout_1.screenLayout)(0, 0).columnMaxWidth, Infinity);
});
(0, node_test_1.default)('dialogs keep the plain width test on phones and the aspect rule on tablets', () => {
    strict_1.default.equal((0, screenLayout_1.dialogLandscape)(600, 560), true);
    strict_1.default.equal((0, screenLayout_1.dialogLandscape)(390, 844), false);
    strict_1.default.equal((0, screenLayout_1.dialogLandscape)(844, 390), true);
    strict_1.default.equal((0, screenLayout_1.dialogLandscape)(820, 760), false);
    strict_1.default.equal((0, screenLayout_1.dialogLandscape)(1024, 768), true);
    strict_1.default.equal((0, screenLayout_1.dialogLandscape)(820, 1180), false);
    strict_1.default.equal((0, screenLayout_1.dialogLandscape)(0, 0), false);
});
(0, node_test_1.default)('tablet layout scales tiles, widens margins and the rail', () => {
    const portrait = (0, screenLayout_1.screenLayout)(820, 1180);
    strict_1.default.equal(portrait.tablet, true);
    strict_1.default.equal(portrait.tileScale, screenLayout_1.TABLET_TILE_SCALE);
    strict_1.default.equal(portrait.margin, screenLayout_1.TABLET_MARGIN);
    strict_1.default.equal(portrait.contentMaxWidth, screenLayout_1.TABLET_CONTENT_MAX_WIDTH);
    const landscape = (0, screenLayout_1.screenLayout)(1180, 820);
    strict_1.default.equal(landscape.railWidth, screenLayout_1.TABLET_NAV_RAIL_WIDTH);
    strict_1.default.equal(landscape.contentMaxWidth, screenLayout_1.TABLET_LANDSCAPE_CONTENT_MAX_WIDTH);
    strict_1.default.ok(screenLayout_1.TABLET_TILE_SCALE >= 1.3 && screenLayout_1.TABLET_TILE_SCALE <= 1.4);
    strict_1.default.ok(screenLayout_1.TABLET_MARGIN >= 40 && screenLayout_1.TABLET_MARGIN <= 48);
});
(0, node_test_1.default)('tablet tiles fill the content width at about 1.3 to 1.4 times a phone tile', () => {
    const tileWidth = (width, columns, margin, rail) => (width - 2 * margin - rail - 10 * (columns - 1)) / columns;
    const phone = tileWidth(390, 4, 16, 0);
    const portrait = tileWidth(820, 6, screenLayout_1.TABLET_MARGIN, 0);
    const landscape = tileWidth(1180, 8, screenLayout_1.TABLET_MARGIN, screenLayout_1.TABLET_NAV_RAIL_WIDTH);
    strict_1.default.ok(portrait / phone > 1.2 && portrait / phone < 1.5);
    strict_1.default.ok(landscape / phone > 1.2 && landscape / phone < 1.5);
});
