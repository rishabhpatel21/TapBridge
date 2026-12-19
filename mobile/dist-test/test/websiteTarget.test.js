"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const popularSites_1 = require("../src/services/popularSites");
const websiteTarget_1 = require("../src/services/websiteTarget");
const urlOf = (input) => {
    const result = (0, websiteTarget_1.normalizeWebsiteTarget)(input);
    return result.ok ? result.url : null;
};
(0, node_test_1.default)('a bare domain gets https added', () => {
    strict_1.default.equal(urlOf('rishabhpatel.me'), 'https://rishabhpatel.me/');
    strict_1.default.equal(urlOf('  www.example.com  '), 'https://www.example.com/');
});
(0, node_test_1.default)('paths, queries and ports are kept', () => {
    strict_1.default.equal(urlOf('example.com/a/b?x=1'), 'https://example.com/a/b?x=1');
    strict_1.default.equal(urlOf('example.com:8443/app'), 'https://example.com:8443/app');
    strict_1.default.equal(urlOf('http://example.com'), 'http://example.com/');
    strict_1.default.equal(urlOf('HTTPS://Example.com/Path'), 'https://example.com/Path');
});
(0, node_test_1.default)('other schemes are refused', () => {
    for (const bad of [
        'javascript:alert(1)',
        'data:text/html,hi',
        'file:///etc/passwd',
        'mailto:a@b.co',
        'ftp://example.com'
    ]) {
        strict_1.default.equal((0, websiteTarget_1.normalizeWebsiteTarget)(bad).ok, false, bad);
    }
});
(0, node_test_1.default)('empty, spaced, credentialed and dotless input is refused', () => {
    for (const bad of ['', '   ', 'my site.com', 'https://user:pw@example.com', 'localhost']) {
        strict_1.default.equal((0, websiteTarget_1.normalizeWebsiteTarget)(bad).ok, false, bad);
    }
    strict_1.default.equal((0, websiteTarget_1.normalizeWebsiteTarget)(`example.com/${'a'.repeat(3000)}`).ok, false);
});
(0, node_test_1.default)('every popular site is already a valid address with a unique id', () => {
    const ids = new Set(popularSites_1.POPULAR_SITES.map((site) => site.id));
    strict_1.default.equal(ids.size, popularSites_1.POPULAR_SITES.length);
    for (const site of popularSites_1.POPULAR_SITES)
        strict_1.default.equal(urlOf(site.url), site.url, site.name);
});
