const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, readdir, rm } = require('node:fs/promises')
const { randomUUID, randomBytes } = require('node:crypto')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { createDownloadLaunch } = require('../download-launch.cjs')
const { browserReceipt } = require('../receipt-browser.cjs')

/** Exercise real atomic writes without touching a local user's profile. */
async function setup(t) {
  const profile = await mkdtemp(join(tmpdir(), 'download-launch-'))
  t.after(() => rm(profile, { recursive: true, force: true }))
  const calls = [], browsers = []
  const code = randomBytes(32).toString('base64url')
  return { profile, calls, browsers, options: {
    profile, version: '0.6.3', target: 'linux-x64', pause: async () => {},
    receive: async params => { browsers.push(params); return code },
    fetcher: async (_, request) => { calls.push(JSON.parse(request.body)); return new Response(null, { status: calls.length === 1 ? 404 : 204 }) },
  } }
}

test('consent gates the browser, storage and network, retries share a process UUID', async t => {
  const { profile, calls, browsers, options } = await setup(t)
  const grant = createDownloadLaunch(options)
  await grant.setAllowed(false)
  assert.deepEqual(await readdir(profile), [])
  assert.equal(browsers.length, 0)
  await Promise.all([grant.setAllowed(true), grant.setAllowed(true)])
  await grant.setAllowed(true)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0], calls[1])
  await createDownloadLaunch({ ...options, launchId: randomUUID() }).setAllowed(true)
  assert.equal(browsers.length, 1)
  assert.equal(calls[0].installation, calls[2].installation)
  assert.equal(calls[0].code, calls[2].code)
  assert.notEqual(calls[0].launchId, calls[2].launchId)
  await createDownloadLaunch({ ...options, version: '0.6.4' }).setAllowed(true)
  assert.equal(browsers.length, 2)
  assert.equal(calls[0].installation, calls[3].installation)
})

test('missing cookie, unsupported platform and cancelled receipt cannot report', async t => {
  const { calls, options } = await setup(t)
  await createDownloadLaunch({ ...options, target: 'mac-arm64' }).setAllowed(true)
  const waiting = Promise.withResolvers()
  const active = createDownloadLaunch({ ...options, receive: ({ signal }) => {
    waiting.resolve()
    return new Promise(resolve => signal.addEventListener('abort', () => resolve('a'.repeat(43))))
  } })
  const pending = active.setAllowed(true)
  await waiting.promise
  active.setAllowed(false)
  await pending
  await createDownloadLaunch({ ...options, receive: async () => null }).setAllowed(true)
  await createDownloadLaunch(options).setAllowed(true)
  assert.equal(calls.length, 0)
})

test('loopback accepts only the current state and an exact local origin', async () => {
  const code = randomBytes(32).toString('base64url')
  const result = await browserReceipt({ target: 'windows-x64', version: '0.6.3', signal: AbortSignal.timeout(5000),
    openBrowser: async href => {
      const { origin, searchParams } = new URL(href)
      assert.equal(origin, 'https://www.chorono.com')
      const host = 'http://127.0.0.1:' + searchParams.get('port')
      const post = (origin, state) => fetch(host + '/receipt', {
        method: 'POST', headers: { origin }, body: new URLSearchParams({ state, code }).toString(),
      })
      const state = searchParams.get('state')
      assert.equal((await post('https://other.example', state)).status, 403)
      assert.equal((await post(host, 'invalid')).status, 403)
      assert.equal((await post(host, state)).status, 204)
    } })
  assert.equal(result, code)
})
