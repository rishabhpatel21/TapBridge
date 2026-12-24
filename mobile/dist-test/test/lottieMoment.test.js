"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_test_1 = __importDefault(require("node:test"));
const strict_1 = __importDefault(require("node:assert/strict"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const lottieMoment_1 = require("../src/services/lottieMoment");
const LOTTIE_DIR = node_path_1.default.join(__dirname, '..', '..', 'assets', 'lottie');
const EXPECTED = [
    'approval-check',
    'empty-no-pc',
    'empty-obs',
    'empty-offline',
    'launch-failure',
    'launch-success',
    'splash-logo'
];
(0, node_test_1.default)('the module being missing always shows the plain icon', () => {
    strict_1.default.equal((0, lottieMoment_1.lottieModeFor)(false, false), 'fallback');
    strict_1.default.equal((0, lottieMoment_1.lottieModeFor)(true, false), 'fallback');
});
(0, node_test_1.default)('reduced motion shows the finished frame and otherwise the animation plays', () => {
    strict_1.default.equal((0, lottieMoment_1.lottieModeFor)(true, true), 'static');
    strict_1.default.equal((0, lottieMoment_1.lottieModeFor)(false, true), 'animated');
});
(0, node_test_1.default)('only layers that have a tint get a colour filter', () => {
    strict_1.default.deepEqual((0, lottieMoment_1.momentColorFilters)({}), []);
    strict_1.default.deepEqual((0, lottieMoment_1.momentColorFilters)({ accent: '#111111', ink: '#eeeeee' }), [
        { keypath: 'accent', color: '#111111' },
        { keypath: 'ink', color: '#eeeeee' }
    ]);
});
(0, node_test_1.default)('every planned animation exists and stays small', () => {
    const files = node_fs_1.default
        .readdirSync(LOTTIE_DIR)
        .filter((file) => file.endsWith('.json'))
        .map((file) => file.replace('.json', ''))
        .sort();
    strict_1.default.deepEqual(files, EXPECTED);
    for (const name of files) {
        strict_1.default.ok(node_fs_1.default.statSync(node_path_1.default.join(LOTTIE_DIR, `${name}.json`)).size < lottieMoment_1.LOTTIE_MAX_BYTES, name);
    }
});
(0, node_test_1.default)('every animation is valid Lottie with themed layers and a positive length', () => {
    const themed = new Set(['accent', 'danger', 'ink']);
    for (const name of EXPECTED) {
        const data = JSON.parse(node_fs_1.default.readFileSync(node_path_1.default.join(LOTTIE_DIR, `${name}.json`), 'utf8'));
        strict_1.default.equal(typeof data.v, 'string', name);
        strict_1.default.ok(data.fr > 0 && data.op > data.ip, `${name} length`);
        strict_1.default.ok(data.w > 0 && data.h > 0, `${name} size`);
        strict_1.default.ok(Array.isArray(data.layers) && data.layers.length > 0, `${name} layers`);
        for (const layer of data.layers) {
            strict_1.default.ok(themed.has(layer.nm), `${name}: layer ${layer.nm} would not take a theme colour`);
            strict_1.default.ok(layer.op >= data.op, `${name}: layer ends before the animation`);
        }
    }
});
