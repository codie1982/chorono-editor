const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes, randomUUID } = require('node:crypto')
const { mkdtemp, rm, readdir } = require('node:fs/promises')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { desktopAccount } = require('../account.cjs')
const { createHomeReader } = require('../home.cjs')
const { createDownloads } = require('../downloads.cjs')

/** Use the real loopback callback and isolated storage. Only the identity
 * provider is simulated. No test value identifies a real account. */
async function fixture(t) {
  const profile = await mkdtemp(join(tmpdir(), 'chorono-session-test-'))
  const state = { profile, logins: [], user: randomUUID(), writes: 0, signedIn: [] }
  const token = () => randomBytes(32).toString('base64url')
  const options = {
    profile,
    safeStorage: { isEncryptionAvailable: () => true,
      encryptString: text => { state.writes++; return Buffer.from(text) }, decryptString: value => value.toString() },
    openBrowser() { state.external = true },
    openAlternate(attempt) { state.alternate = attempt },
    focus() {},
    changed: value => {
      if (value.profile) state.signedIn.push(value.profile.id)
      state.onChange?.()
    },
    fetcher: async (url, request) => {
      const path = new URL(url).pathname
      if (path.endsWith('/start')) {
        const { port, state: nonce } = JSON.parse(request.body)
        state.logins.push('http://127.0.0.1:' + port + '/oauth/callback?state=' + nonce)
        return Response.json({ data: { attempt: token() } })
      }
      if (path.endsWith('/exchange')) return Response.json({ access_token: token(), expires_in: 1000, refresh_token: 'er.' + token() })
      if (path.endsWith('/refresh')) {
        state.refreshes = (state.refreshes ?? 0) + 1
        if (state.offline) throw Error('Offline')
        if (state.expired) return new Response(null, { status: 401 })
        return Response.json({ access_token: token(), expires_in: 1000 })
      }
      if (state.hub && path.includes('/desktop-hub/') && !path.endsWith('/me')) {
        return state.hub(path, state.user)
      }
      if (path.endsWith('/dashboard')) {
        state.reads = (state.reads ?? 0) + 1
        return new Response(null, { status: state.unauthorized ? 401 : 200 })
      }
      if (path.endsWith('/me')) {
        const id = state.user
        state.waiting?.resolve()
        await state.delay?.promise
        return Response.json({ data: { id } })
      }
      if (path.endsWith('/revoke')) {
        state.revocations = (state.revocations ?? 0) + 1
        return new Response(null, { status: 204 })
      }
      throw Error('Unexpected identity operation.')
    },
  }
  let account = desktopAccount(options)
  t.after(async () => { account.stop(); await rm(profile, { recursive: true, force: true }) })
  /** Preserve only the isolated profile across simulated application launches. */
  async function restart() {
    account.stop()
    account = desktopAccount(options)
    await account.restore()
    return account
  }
  return { state, account, restart, confirm: () => fetch(state.logins.at(-1) + '&code=' + token()) }
}

test('private login from guest never opens a browser and cancellation permits a new attempt', async t => {
  const { state, account, confirm } = await fixture(t)
  await account.signInDifferent()
  const first = state.alternate
  assert.equal(state.external, undefined)
  assert.equal(new URL(first.url).origin, 'https://www.chorono.com')
  assert.equal(new URL(first.url).pathname, '/login')
  assert.ok(state.logins[0].startsWith(first.redirect + '?'))
  await account.signInDifferent()
  await account.signIn()
  assert.equal(state.logins.length, 1)
  account.cancelSignIn()
  assert.equal(first.signal.aborted, true)
  assert.equal(account.state().profile, null)
  assert.equal(state.writes, 0)
  await account.signInDifferent()
  first.cancel()
  assert.equal(account.state().signingIn, true)
  assert.notEqual(first.url, state.alternate.url)
  assert.equal((await confirm()).status, 200)
  assert.equal(state.alternate.signal.aborted, true)
  assert.equal(account.state().profile.id, state.user)
})

test('switch verifies the new owner, invalidates previous work and persists only the replacement', async t => {
  const { state, account, confirm, restart } = await fixture(t)
  await account.signIn()
  assert.equal((await confirm()).status, 200)
  const epoch = account.epoch(), first = state.user
  await account.signInDifferent()
  assert.equal(account.state().profile.id, first)
  assert.equal(account.epoch(), epoch)
  state.user = randomUUID()
  assert.equal((await confirm()).status, 200)
  assert.equal(account.state().profile.id, state.user)
  assert.equal(account.state().signingIn, false)
  assert.ok(account.epoch() > epoch)
  assert.equal(state.revocations, 1)
  await assert.rejects(account.request('/dashboard', {}, first), /account changed/)
  assert.equal((await restart()).state().profile.id, state.user)
})

test('closing, declining and cancelling a switch during verification preserve the original vault', async t => {
  const { state, account, confirm, restart } = await fixture(t)
  await account.signIn()
  assert.equal((await confirm()).status, 200)
  const epoch = account.epoch(), first = state.user
  await account.signInDifferent()
  state.alternate.cancel()
  assert.equal(account.state().signingIn, false)
  assert.equal(account.state().profile.id, first)
  await account.signInDifferent()
  assert.equal((await fetch(state.logins.at(-1) + '&error=access_denied')).status, 400)
  assert.equal(account.state().profile.id, first)
  await account.signInDifferent()
  state.delay = Promise.withResolvers()
  state.waiting = Promise.withResolvers()
  state.user = randomUUID()
  const delayed = confirm()
  await state.waiting.promise
  account.cancelSignIn()
  state.delay.resolve()
  assert.equal((await delayed).status, 400)
  assert.equal(account.state().profile.id, first)
  assert.equal(account.epoch(), epoch)
  assert.equal(state.writes, 1)
  state.user = first
  assert.equal((await restart()).state().profile.id, first)
})

test('five-minute deadline closes only the pending login and keeps the verified account', async t => {
  const { state, account, confirm } = await fixture(t)
  await account.signIn()
  assert.equal((await confirm()).status, 200)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await account.signInDifferent()
  t.mock.timers.tick(299_999)
  assert.equal(account.state().signingIn, true)
  t.mock.timers.tick(1)
  assert.equal(account.state().signingIn, false)
  assert.equal(state.alternate.signal.aborted, true)
  assert.equal(account.state().profile.id, state.user)
  assert.match(account.state().error, /timed out/)
  assert.equal(state.writes, 1)
  await account.signInDifferent()
  assert.equal(account.state().error, undefined)
  account.cancelSignIn()
})

test('decline, retry, logout and sign in to a different account', async t => {
  const { state, account, confirm } = await fixture(t)
  await account.signIn()
  assert.equal((await fetch(state.logins[0] + '&error=access_denied')).status, 400)
  assert.equal(account.state().signingIn, false)
  assert.equal(account.state().profile, null)
  assert.equal(state.writes, 0)
  await account.signIn()
  assert.equal((await confirm()).status, 200)
  const first = account.state().profile.id
  await account.signOut()
  assert.deepEqual(await readdir(state.profile), [])
  state.user = randomUUID()
  const second = state.user
  await account.signIn()
  assert.equal((await confirm()).status, 200)
  assert.notEqual(first, account.state().profile.id)
  assert.equal(account.state().profile.id, state.user)
  await account.signOut()
  assert.equal(account.state().profile, null)
  state.user = first
  await account.signIn()
  assert.equal((await confirm()).status, 200)
  assert.equal(account.state().profile.id, first)
  // Identity verification and closing the browser callback both publish.
  const transitions = state.signedIn.filter((id, index, ids) => id !== ids[index - 1])
  assert.deepEqual(transitions, [first, second, first])
})

for (const direct of [false, true]) {
  const sequence = direct ? 'A → B → A' : 'A → guest → B → guest → A'
  test(sequence + ' isolates live readers, offers and pending approvals', t => checkIsolation(t, direct))
}

/** Hold a late A result across each type of account change. Exercise the same
 * dashboard, review and invalidation paths for both transition sequences. */
async function checkIsolation(t, direct) {
  const { state, account, confirm } = await fixture(t)
  const first = state.user, second = randomUUID(), asset = randomUUID(), projectId = randomUUID()
  const row = { projectId, name: 'First project', assetCount: 1, revision: 1, modes: ['2d'],
    size: 12, favorite: true, createdAt: '2026-12-01', updatedAt: '2026-12-01' }
  const sync = { linked: async () => [] }
  const home = createHomeReader(account, sync)
  const downloads = createDownloads({ account, sync, chooseFolder: async () => state.profile })
  state.onChange = () => downloads.invalidate()
  t.after(() => downloads.invalidate(true))
  const waiting = Promise.withResolvers(), release = Promise.withResolvers()
  let delay = false, bodies = 0
  state.hub = async (path, owner) => {
    const reply = data => Response.json({ data })
    const hasProject = owner === first
    if (path.endsWith('/dashboard')) {
      if (hasProject && delay) { waiting.resolve(); await release.promise }
      return reply({ projects: Number(hasProject), assets: Number(hasProject) })
    }
    if (path.endsWith('/projects/storage')) return reply({ storage: {
      usedBytes: hasProject ? 12 : 0, limitBytes: 100, reservedBytes: 0, availableBytes: hasProject ? 88 : 100,
    } })
    if (path.endsWith('/search/projects')) return reply({ items: hasProject ? [row] : [], page: 1, limit: 25, more: false })
    if (path.endsWith('/library')) return reply({ items: hasProject ? [
      { collection: 'test', slug: 'first', variant: 'default', title: 'First example', projectId },
    ] : [], more: false })
    if (hasProject && path.endsWith('/projects/' + projectId)) return reply({
      id: projectId, revision: 1, name: row.name, assets: [{ id: asset, path: 'assets/raw/example.png', size: 12 }],
    })
    if (path.includes('/assets/')) bodies++
    throw Error('Unexpected Hub read.')
  }
  /** Select a fresh Web identity with or without an intermediate guest session. */
  async function login(owner) {
    if (!direct && account.state().profile) await account.signOut()
    if (!direct) assert.equal(account.state().profile, null)
    state.user = owner
    if (direct) await account.signInDifferent()
    else await account.signIn()
    assert.equal((await confirm()).status, 200)
    assert.equal(account.state().profile.id, owner)
  }
  await login(first)
  const initial = await home.summary(first)
  assert.equal(initial.library.total, 1)
  assert.equal(initial.storage.usedBytes, 12)
  assert.equal(initial.recent[0].favorite, true)
  const [offer] = await downloads.discover(first)
  assert.equal(offer.bytes, 12)
  const plan = await downloads.review(first, offer.projectId)
  assert.equal(plan.files[0].id, asset)
  delay = true
  const stale = assert.rejects(home.summary(first), /account changed/)
  await waiting.promise
  await login(second)
  const next = await home.summary(second)
  assert.deepEqual([next.projects, next.assets, next.storage.usedBytes, next.library.total], [0, 0, 0, 0])
  assert.deepEqual(next.recent, [])
  assert.deepEqual(await downloads.discover(second), [])
  assert.deepEqual(downloads.list(second), [])
  await assert.rejects(downloads.approve(plan.token, [asset]), /Review/)
  release.resolve()
  await stale
  await login(first)
  assert.deepEqual(await home.summary(first), initial)
  assert.deepEqual(await downloads.discover(first), [offer])
  assert.equal(bodies, 0)
}

test('offline launch keeps the local session and revalidates the original account on reconnect', async t => {
  const { state, account, confirm, restart } = await fixture(t)
  await account.signIn()
  assert.equal((await confirm()).status, 200)
  state.offline = true
  const reopened = await restart()
  assert.equal(reopened.state().profile, null)
  assert.deepEqual(await readdir(state.profile), ['chorono-hub-session'])
  state.offline = false
  assert.equal((await reopened.request('/dashboard', {}, state.user)).status, 200)
  assert.equal(reopened.state().profile.id, state.user)
  assert.equal(state.refreshes, 2)
  assert.equal(state.reads, 1)
})

test('revoked refresh leaves a guest on restart and cannot recover private dashboard data', async t => {
  const { state, account, confirm, restart } = await fixture(t)
  await account.signIn()
  assert.equal((await confirm()).status, 200)
  state.expired = true
  const reopened = await restart()
  assert.equal(reopened.state().profile, null)
  assert.deepEqual(await readdir(state.profile), [])
  await assert.rejects(reopened.request('/dashboard', {}, state.user), /Sign in/)
  assert.equal(state.refreshes, 1)
  assert.equal(state.reads, undefined)
})

test('two unauthorized dashboard responses cause one refresh then sign-out', async t => {
  const { state, account, confirm } = await fixture(t)
  await account.signIn()
  assert.equal((await confirm()).status, 200)
  state.unauthorized = true
  assert.equal((await account.request('/dashboard', {}, state.user)).status, 401)
  assert.equal(state.refreshes, 1)
  assert.equal(state.reads, 2)
  assert.equal(account.state().profile, null)
  assert.match(account.state().error, /expired/)
  assert.deepEqual(await readdir(state.profile), [])
})

test('cancel during identity verification cannot publish a delayed login or write a vault', async t => {
  const { state, account, confirm } = await fixture(t)
  state.delay = Promise.withResolvers()
  state.waiting = Promise.withResolvers()
  await account.signIn()
  const response = confirm()
  await state.waiting.promise
  await account.signOut()
  state.delay.resolve()
  assert.equal((await response).status, 400)
  assert.deepEqual(state.signedIn, [])
  assert.equal(state.writes, 0)
  assert.equal(account.state().profile, null)
  assert.equal(account.state().signingIn, false)
})
