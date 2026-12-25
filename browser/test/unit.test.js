'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { resolveInput: r, stripTracking, isPrivateHost, isThirdParty, calc } = require('../src/urls');

test('address bar tells addresses from searches', () => {
  assert.equal(r('github.com/a'), 'https://github.com/a');
  assert.equal(r('localhost:3000'), 'http://localhost:3000/');
  assert.equal(r('192.168.1.1'), 'http://192.168.1.1/');
  assert.equal(r('macbook.local'), 'http://macbook.local/');
  assert.match(r('main.js'), /duckduckgo/);
  assert.match(r('what is a vpc?', 'google'), /google\.com\/search\?q=what%20is%20a%20vpc%3F/);
  assert.equal(r('!yt telugu songs'), 'https://www.youtube.com/results?search_query=telugu%20songs');
  assert.equal(r('terraform !gh'), 'https://github.com/search?q=terraform');
  assert.match(r('!constructor x'), /duckduckgo/);
  assert.match(r('? github.com'), /duckduckgo.*github\.com/);
  assert.match(r('javascript:alert(1)'), /duckduckgo/);
  assert.match(r('me@example.com'), /duckduckgo/);
  assert.match(r('cost $& 5'), /cost%20%24%26%205/);
  assert.equal(r('  '), null);
});
test('tracking parameters go, everything else is untouched', () => {
  assert.equal(stripTracking('https://a.com/?id=1&utm_source=x&fbclid=y#z'), 'https://a.com/?id=1#z');
  assert.equal(stripTracking('https://a.com/?gclid=1'), 'https://a.com/');
  assert.equal(stripTracking('https://a.com/?q=a+b%20c'), 'https://a.com/?q=a+b%20c');
});
test('private network addresses', () => {
  for (const h of ['localhost', '127.0.0.1', '10.1.1.1', '172.20.0.1', '192.168.0.9', '169.254.169.254', '100.100.1.1', '[::1]', '[fd00::1]', '[::ffff:7f00:1]', 'mac.local', 'router', '0.0.0.0', 'x.localhost.']) assert.ok(isPrivateHost(h), h);
  for (const h of ['example.com', '8.8.8.8', '172.32.0.1', '100.128.0.1', '[2606:4700::1]']) assert.ok(!isPrivateHost(h), h);
});
test('third party', () => {
  assert.ok(isThirdParty('https://t.co/x', 'https://a.com'));
  assert.ok(!isThirdParty('https://cdn.a.co.uk/x', 'https://www.a.co.uk'));
  assert.ok(isThirdParty('https://x.github.io', 'https://y.github.io'));
});
test('arithmetic', () => {
  assert.equal(calc('12*(3+4)'), '84'); assert.equal(calc('0.1+0.2'), '0.3'); assert.equal(calc('2^3^2'), '512'); assert.equal(calc('-2^2'), '-4');
  for (const s of ['2+', '1/0', 'github.com', '5', '(1+2', '2024-']) assert.equal(calc(s), null, s);
});
