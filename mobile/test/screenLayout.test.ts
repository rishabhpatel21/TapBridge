import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LANDSCAPE_COLUMNS,
  LANDSCAPE_CONTENT_MAX_WIDTH,
  NAV_RAIL_WIDTH,
  PORTRAIT_COLUMNS,
  TABLET_CONTENT_MAX_WIDTH,
  TABLET_LANDSCAPE_COLUMNS,
  TABLET_LANDSCAPE_CONTENT_MAX_WIDTH,
  TABLET_MARGIN,
  TABLET_NAV_RAIL_WIDTH,
  TABLET_PORTRAIT_COLUMNS,
  TABLET_TILE_SCALE,
  gridColumns,
  dialogLandscape,
  isLandscape,
  screenLayout,
  sizeClassOf
} from '../src/services/screenLayout';

test('phones held upright are portrait and keep four columns', () => {
  assert.equal(isLandscape(390, 844), false);
  assert.equal(gridColumns(390, 844), PORTRAIT_COLUMNS);
});

test('phones on their side are landscape with a wider grid', () => {
  assert.equal(isLandscape(844, 390), true);
  assert.equal(gridColumns(844, 390), LANDSCAPE_COLUMNS);
});

test('small landscape screens drop columns but never below four', () => {
  assert.equal(gridColumns(568, 320), 5);
  assert.equal(gridColumns(480, 320), PORTRAIT_COLUMNS);
});

test('near-square screens such as split windows count as portrait', () => {
  assert.equal(isLandscape(600, 560), false);
  assert.equal(gridColumns(600, 560), PORTRAIT_COLUMNS);
});

test('zero or invalid sizes fall back to portrait', () => {
  assert.equal(isLandscape(0, 0), false);
  assert.equal(screenLayout(0, 800).landscape, false);
  assert.equal(screenLayout(0, 800).columns, PORTRAIT_COLUMNS);
});

test('size class follows the shortest side, so rotating does not change it', () => {
  assert.equal(sizeClassOf(390, 844), 'phone');
  assert.equal(sizeClassOf(844, 390), 'phone');
  assert.equal(sizeClassOf(820, 1180), 'tablet');
  assert.equal(sizeClassOf(1180, 820), 'tablet');
  assert.equal(sizeClassOf(800, 1280), 'tablet');
});

test('the tablet threshold is inclusive at 600dp', () => {
  assert.equal(sizeClassOf(600, 960), 'tablet');
  assert.equal(sizeClassOf(599, 960), 'phone');
  assert.equal(sizeClassOf(960, 599), 'phone');
});

test('large phones and split windows stay phone class', () => {
  assert.equal(sizeClassOf(932, 430), 'phone');
  assert.equal(sizeClassOf(430, 932), 'phone');
  assert.equal(sizeClassOf(500, 1180), 'phone');
});

test('zero, negative and non-finite sizes fall back to phone', () => {
  assert.equal(sizeClassOf(0, 0), 'phone');
  assert.equal(sizeClassOf(0, 1180), 'phone');
  assert.equal(sizeClassOf(-820, 1180), 'phone');
  assert.equal(sizeClassOf(Number.NaN, 1180), 'phone');
  assert.equal(sizeClassOf(Infinity, Infinity), 'phone');
  assert.equal(isLandscape(Number.NaN, 800), false);
  assert.deepEqual(screenLayout(0, 0).tablet, false);
});

test('tablet portrait uses six columns, tablet landscape eight', () => {
  assert.equal(gridColumns(820, 1180), TABLET_PORTRAIT_COLUMNS);
  assert.equal(gridColumns(1180, 820), TABLET_LANDSCAPE_COLUMNS);
  assert.equal(gridColumns(800, 1280), 6);
  assert.equal(gridColumns(1280, 800), 8);
});

test('small tablets in landscape drop columns but never below six', () => {
  assert.equal(gridColumns(960, 600), 7);
  assert.equal(gridColumns(900, 700), 7);
  assert.equal(gridColumns(800, 600), TABLET_PORTRAIT_COLUMNS);
});

test('near-square tablet windows count as portrait with six columns', () => {
  assert.equal(isLandscape(820, 760), false);
  assert.equal(gridColumns(820, 760), TABLET_PORTRAIT_COLUMNS);
});

test('phone layout values are unchanged', () => {
  assert.deepEqual(screenLayout(390, 844), {
    landscape: false,
    columns: 4,
    sizeClass: 'phone',
    tablet: false,
    tileScale: 1,
    railWidth: NAV_RAIL_WIDTH,
    margin: 16,
    contentMaxWidth: Infinity,
    columnMaxWidth: Infinity
  });
  const side = screenLayout(844, 390);
  assert.equal(side.columns, 8);
  assert.equal(side.railWidth, NAV_RAIL_WIDTH);
  assert.equal(side.contentMaxWidth, LANDSCAPE_CONTENT_MAX_WIDTH);
});

test('single-column screens are capped at 720dp on tablets in both orientations', () => {
  assert.equal(screenLayout(820, 1180).columnMaxWidth, TABLET_CONTENT_MAX_WIDTH);
  assert.equal(screenLayout(1180, 820).columnMaxWidth, TABLET_CONTENT_MAX_WIDTH);
  assert.equal(screenLayout(844, 390).columnMaxWidth, LANDSCAPE_CONTENT_MAX_WIDTH);
  assert.equal(screenLayout(0, 0).columnMaxWidth, Infinity);
});

test('dialogs keep the plain width test on phones and the aspect rule on tablets', () => {
  assert.equal(dialogLandscape(600, 560), true);
  assert.equal(dialogLandscape(390, 844), false);
  assert.equal(dialogLandscape(844, 390), true);
  assert.equal(dialogLandscape(820, 760), false);
  assert.equal(dialogLandscape(1024, 768), true);
  assert.equal(dialogLandscape(820, 1180), false);
  assert.equal(dialogLandscape(0, 0), false);
});

test('tablet layout scales tiles, widens margins and the rail', () => {
  const portrait = screenLayout(820, 1180);
  assert.equal(portrait.tablet, true);
  assert.equal(portrait.tileScale, TABLET_TILE_SCALE);
  assert.equal(portrait.margin, TABLET_MARGIN);
  assert.equal(portrait.contentMaxWidth, TABLET_CONTENT_MAX_WIDTH);
  const landscape = screenLayout(1180, 820);
  assert.equal(landscape.railWidth, TABLET_NAV_RAIL_WIDTH);
  assert.equal(landscape.contentMaxWidth, TABLET_LANDSCAPE_CONTENT_MAX_WIDTH);
  assert.ok(TABLET_TILE_SCALE >= 1.3 && TABLET_TILE_SCALE <= 1.4);
  assert.ok(TABLET_MARGIN >= 40 && TABLET_MARGIN <= 48);
});

test('tablet tiles fill the content width at about 1.3 to 1.4 times a phone tile', () => {
  const tileWidth = (width: number, columns: number, margin: number, rail: number) =>
    (width - 2 * margin - rail - 10 * (columns - 1)) / columns;
  const phone = tileWidth(390, 4, 16, 0);
  const portrait = tileWidth(820, 6, TABLET_MARGIN, 0);
  const landscape = tileWidth(1180, 8, TABLET_MARGIN, TABLET_NAV_RAIL_WIDTH);
  assert.ok(portrait / phone > 1.2 && portrait / phone < 1.5);
  assert.ok(landscape / phone > 1.2 && landscape / phone < 1.5);
});
