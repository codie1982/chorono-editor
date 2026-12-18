const assert = require('node:assert/strict')
const { createHash, randomBytes } = require('node:crypto')
const { mkdtemp, readFile, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const test = require('node:test')
const { desktopAccount } = require('../account.cjs')

test('sign-in opens Chorono Web, redeems a matching one-time callback and restores the saved session', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'chorono-web-login-test-'))
  const key = () => randomBytes(32).toString('base64url')
  const digest = value => createHash('sha256').update(value).digest('base64url')
  const configuration = { web: 'https://www.chorono.example', auth: 'https://api.chorono.example/desktop-auth', api: 'https://api.chorono.example/desktop-hub' }
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: text => Buffer.from(text),
    decryptString: bytes => bytes.toString('utf8'),
  }
  const owner = { id: 'account-1', email: 'member@example.test', displayName: 'Example' }
  const attempt = key()
  const code = key()
  const refresh = 'er.' + key()
  const access = 'ed.' + key()
  let callbackDetails, opened, returned = false, revoked = false, refreshed = false
  async function fetcher(url, request) {
    const path = new URL(url).pathname
    const body = request.body && JSON.parse(request.body)
    switch (path) {
      case '/desktop-auth/start':
        callbackDetails = body
        return Response.json({ data: { attempt } }, { status: 201 })
      case '/desktop-auth/exchange':
        assert.equal(body.attempt, attempt)
        assert.equal(body.code, code)
        assert.equal(digest(body.verifier), callbackDetails.challenge)
        return Response.json({ access_token: access, refresh_token: refresh, expires_in: 900 })
      case '/render/jobs':
        assert.equal(request.headers.Authorization, 'Bearer ' + access)
        assert.equal(request.redirect, 'error')
        return Response.json([])
      case '/desktop-hub/me':
        assert.equal(request.headers.Authorization, 'Bearer ' + access)
        return Response.json({ data: owner })
      case '/desktop-auth/refresh':
        assert.equal(body.refreshToken, refresh)
        refreshed = true
        return Response.json({ access_token: access, expires_in: 900 })
      case '/desktop-auth/revoke':
        assert.equal(body.refreshToken, refresh)
        revoked = true
        return new Response(null, { status: 204 })
      default:
        throw new Error('Unexpected identity endpoint: ' + url)
    }
  }
  const deps = { profile, safeStorage, configuration, fetcher, openBrowser: url => { opened = new URL(url) },
    focus: () => { returned = true } }
  const first = desktopAccount(deps)
  let second
  try {
    assert.equal((await first.signIn()).signingIn, true)
    assert.equal(opened.origin + opened.pathname, configuration.web + '/login')
    assert.deepEqual([...opened.searchParams], [['desktop', attempt]])
    const uri = 'http://127.0.0.1:' + callbackDetails.port + '/oauth/callback'
    const invalid = await fetch(uri + '?' + new URLSearchParams({ code, state: key() }))
    assert.equal(invalid.status, 400)
    assert.equal(first.state().profile, null)
    const valid = await fetch(uri + '?' + new URLSearchParams({ code, state: callbackDetails.state }))
    assert.equal(valid.status, 200)
    assert.ok(returned)
    assert.deepEqual(first.state().profile, owner)
    assert.deepEqual(await (await first.request('/render/jobs', {}, owner.id)).json(), [])
    await assert.rejects(first.request('/render/../cms'), /Invalid Hub/)
    await assert.rejects(first.request('/render/jobs', {}, 'another'), /account changed/)
    first.stop()

    second = desktopAccount(deps)
    await second.restore()
    assert.ok(refreshed)
    assert.deepEqual(second.state().profile, owner)
    await second.signOut()
    assert.ok(revoked)
    assert.equal(second.state().profile, null)
    await assert.rejects(readFile(join(profile, 'chorono-hub-session')), { code: 'ENOENT' })
  } finally {
    first.stop()
    second?.stop()
    await rm(profile, { recursive: true, force: true })
  }
})
