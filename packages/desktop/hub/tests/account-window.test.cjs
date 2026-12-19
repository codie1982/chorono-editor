const { test } = require('node:test')
const assert = require('node:assert/strict')
const { allowsLoginNavigation } = require('../account-window.cjs')

test('isolated Web login only allows this attempt and its own loopback return', () => {
  const login = new URL('https://www.chorono.com/login?desktop=test')
  const callback = new URL('http://127.0.0.1:12345/oauth/callback')
  const allowed = value => allowsLoginNavigation(value, login, callback)
  assert.equal(allowed(login.href), true)
  assert.equal(allowed(callback.href + '?code=test&state=test'), true)
  for (const value of [
    'bad url', 'about:blank', 'file:///login?desktop=test', 'https://example.org/login?desktop=test',
    'https://name@www.chorono.com/login?desktop=test', 'https://www.chorono.com/login?desktop=other',
    'https://www.chorono.com/dashboard', 'http://127.0.0.1:12346/oauth/callback',
    'http://127.0.0.1:12345/other',
  ]) assert.equal(allowed(value), false)
})
