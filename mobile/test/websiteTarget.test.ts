import assert from 'node:assert/strict';
import test from 'node:test';
import { POPULAR_SITES } from '../src/services/popularSites';
import { normalizeWebsiteTarget } from '../src/services/websiteTarget';

const urlOf = (input: string): string | null => {
  const result = normalizeWebsiteTarget(input);
  return result.ok ? result.url : null;
};

test('a bare domain gets https added', () => {
  assert.equal(urlOf('rishabhpatel.me'), 'https://rishabhpatel.me/');
  assert.equal(urlOf('  www.example.com  '), 'https://www.example.com/');
});

test('paths, queries and ports are kept', () => {
  assert.equal(urlOf('example.com/a/b?x=1'), 'https://example.com/a/b?x=1');
  assert.equal(urlOf('example.com:8443/app'), 'https://example.com:8443/app');
  assert.equal(urlOf('http://example.com'), 'http://example.com/');
  assert.equal(urlOf('HTTPS://Example.com/Path'), 'https://example.com/Path');
});

test('other schemes are refused', () => {
  for (const bad of [
    'javascript:alert(1)',
    'data:text/html,hi',
    'file:///etc/passwd',
    'mailto:a@b.co',
    'ftp://example.com'
  ]) {
    assert.equal(normalizeWebsiteTarget(bad).ok, false, bad);
  }
});

test('empty, spaced, credentialed and dotless input is refused', () => {
  for (const bad of ['', '   ', 'my site.com', 'https://user:pw@example.com', 'localhost']) {
    assert.equal(normalizeWebsiteTarget(bad).ok, false, bad);
  }
  assert.equal(normalizeWebsiteTarget(`example.com/${'a'.repeat(3000)}`).ok, false);
});

test('every popular site is already a valid address with a unique id', () => {
  const ids = new Set(POPULAR_SITES.map((site) => site.id));
  assert.equal(ids.size, POPULAR_SITES.length);
  for (const site of POPULAR_SITES) assert.equal(urlOf(site.url), site.url, site.name);
});
