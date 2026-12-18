const test = require('node:test');
const assert = require('node:assert/strict');

process.env.BASE_URL = 'https://sho.rt';
const { TtlLru } = require('../src/lib/lru');
const { parseUserAgent, refererHost } = require('../src/lib/ua');
const { validateOriginalUrl, validateAlias, isValidCode } = require('../src/lib/url');
const { createBatcher } = require('../src/modules/analytics/analytics.processor');
const { renderQr } = require('../src/modules/qr/qr.service');

test('LRU evicts the oldest entry and honours TTL', async () => {
  const c = new TtlLru({ max: 2, ttlMs: 20 });
  c.set('a', 1); c.set('b', 2); c.set('c', 3);
  assert.equal(c.get('a'), undefined);
  assert.equal(c.get('c'), 3);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(c.get('c'), undefined);
});

test('user agent parsing', () => {
  const chrome = parseUserAgent('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120 Safari/537.36');
  assert.deepEqual([chrome.browser, chrome.os, chrome.device, chrome.isBot], ['Chrome', 'Windows', 'desktop', false]);
  const iphone = parseUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17 Safari/604.1');
  assert.deepEqual([iphone.browser, iphone.os, iphone.device], ['Safari', 'iOS', 'mobile']);
  assert.equal(parseUserAgent('Slackbot-LinkExpanding 1.0').isBot, true);
  assert.equal(parseUserAgent('').isBot, true);
  assert.equal(refererHost('https://www.Example.com/x?y=1'), 'example.com');
  assert.equal(refererHost('not a url'), null);
});

test('URL validation', () => {
  assert.equal(validateOriginalUrl('example.com/a b'.replace(' ', '')), 'https://example.com/ab');
  for (const bad of ['javascript:alert(1)', 'http://127.0.0.1/x', 'http://10.1.2.3', 'http://[::1]/', 'https://u:p@example.com',
    'https://sho.rt/abc', 'ftp://example.com', '', 'http://' + 'a'.repeat(3000) + '.com']) {
    assert.throws(() => validateOriginalUrl(bad), /./, bad);
  }
});

test('alias and code validation', () => {
  assert.equal(validateAlias('my-resume'), 'my-resume');
  for (const bad of ['ab', 'api', 'has space', 'x'.repeat(33), 'ünï']) assert.throws(() => validateAlias(bad));
  assert.equal(isValidCode('favicon.ico'), false);
  assert.equal(isValidCode('aB3_-9'), true);
});

test('batcher flushes on size and on timer, and rejects all jobs when the write fails', async () => {
  const writes = [];
  const b = createBatcher({ batchSize: 3, flushMs: 20, write: async (evs) => { writes.push(evs.length); } });
  await Promise.all([1, 2, 3].map((n) => b.add({ ts: Date.now(), n })));   // size trigger
  await b.add({ ts: Date.now() });                                          // timer trigger
  assert.deepEqual(writes, [3, 1]);

  const bad = createBatcher({ batchSize: 2, flushMs: 20, write: async () => { throw new Error('db down'); } });
  const results = await Promise.allSettled([bad.add({ ts: 1 }), bad.add({ ts: 2 })]);
  assert.ok(results.every((r) => r.status === 'rejected'));
});

test('QR renders png and svg', async () => {
  const png = await renderQr('https://sho.rt/abc?s=qr', { size: '256' });
  assert.equal(png.contentType, 'image/png');
  assert.equal(png.body.subarray(1, 4).toString(), 'PNG');
  const svg = await renderQr('https://sho.rt/abc', { format: 'svg', dark: 'ff0000' });
  assert.match(svg.body, /^<svg/);
  assert.match(svg.body, /#ff0000/);
});
