const { createHash, randomBytes, timingSafeEqual } = require('node:crypto')
const { createServer } = require('node:http')
const { once } = require('node:events')
const { join } = require('node:path')
const { readFile, rm } = require('node:fs/promises')
const { writeAtomic } = require('../project/files.cjs')

const production = {
  issuer: 'https://api-auth.tinnten.com/realms/chorono-realm',
  api: 'https://api.chorono.com/api/v1/desktop-hub',
  client: 'chorono-editor-desktop',
  web: 'https://www.chorono.com',
  auth: 'https://api.chorono.com/api/v1/desktop-auth',
}
const linkKey = /^[A-Za-z0-9_-]{43}$/
const linked = token => typeof token === 'string' && token.startsWith('er.')
const random = () => randomBytes(32).toString('base64url')
const equality = (a, b) => typeof a === 'string' && a.length === b.length &&
  Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** Read a bounded stream. The optional observer receives cumulative decoded
 * bytes within the limit, before any asset checksum or disk verification. */
async function bounded(response, limit, onBytes) {
  if (Number(response.headers.get('content-length')) > limit) throw new Error('The response is too large.')
  if (!response.body) return Buffer.alloc(0)
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) { await reader.cancel(); throw new Error('The response is too large.') }
      chunks.push(value)
      onBytes?.(size)
    }
    return Buffer.concat(chunks, size)
  } finally { reader.releaseLock() }
}

/** Own browser login transactions and token storage in Electron main.
 * The renderer receives only profile and status, never codes or tokens. */
function desktopAccount({ profile, safeStorage, openBrowser, openAlternate, focus, changed = () => {}, configuration = production, fetcher = fetch }) {
  const vault = join(profile, 'chorono-hub-session')
  const config = { ...configuration }
  let tokens, identity, refresh, pending, generation = 0, lastError
  let initialized
  let vaultWork = Promise.resolve()
  /** Serialize vault changes so a delayed refresh cannot replace the new login on disk. */
  function changeVault(operation) {
    const result = vaultWork.then(operation)
    vaultWork = result.catch(() => {})
    return result
  }
  const clearVault = () => changeVault(() => rm(vault, { force: true }))
  const requests = new AbortController()
  const secureVault = () => safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text'
  const state = () => ({ profile: identity ?? null, signingIn: Boolean(pending), error: lastError })
  const publish = () => changed(state())

  /** Profiles made by earlier builds can still refresh their saved token. */
  async function legacyRefresh(saved) {
    const response = await fetcher(config.issuer + '/protocol/openid-connect/token', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      body: new URLSearchParams({ grant_type: 'refresh_token', client_id: config.client, refresh_token: saved }),
    })
    return readSession(response)
  }

  function desktopAuth(path, fields, signal) {
    return fetcher(config.auth + path, {
      method: 'POST', redirect: 'error',
      signal: AbortSignal.any([signal ?? requests.signal, AbortSignal.timeout(12000)]),
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields),
    })
  }

  async function readSession(response) {
    if (!response.ok) {
      await response.body?.cancel()
      throw Object.assign(new Error('Chorono sign-in could not be verified.'), { invalid: response.status === 400 || response.status === 401 })
    }
    const data = JSON.parse(await bounded(response, 128 * 1024))
    if (typeof data.access_token !== 'string' || !data.access_token || !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
      throw new Error('Chorono returned an invalid session.')
    }
    return { access: data.access_token, refresh: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
      expires: Date.now() + data.expires_in * 1000 }
  }

  async function send(path, options, session, epoch) {
    if (epoch !== generation || !session?.access) throw new Error('Sign in to Chorono.')
    const url = path.startsWith('/render/') ? new URL('../render/' + path.slice(8), config.api + '/').href : config.api + path
    const response = await fetcher(url, {
      ...options, redirect: 'error',
      signal: AbortSignal.any([options.signal ?? AbortSignal.timeout(90000), requests.signal]),
      headers: { ...options.headers, Authorization: 'Bearer ' + session.access },
    })
    if (epoch !== generation) { await response.body?.cancel(); throw new Error('The account changed.') }
    return response
  }

  /** Verify the candidate before replacing a session. Cancellation is honored
   * through staging. The atomic rename starts the final non-cancellable commit. */
  async function apply(session, epoch, expectedUser, login) {
    const signal = login?.signal
    const result = await send('/me', { signal: signal ?? AbortSignal.timeout(12000) }, session, epoch)
    if (!result.ok) {
      await result.body?.cancel()
      throw Object.assign(new Error('This account could not be verified.'), { invalid: result.status === 401 })
    }
    const data = JSON.parse(await bounded(result, 16384)).data
    if (epoch !== generation || typeof data?.id !== 'string' || !data.id || (expectedUser && data.id !== expectedUser)) {
      throw new Error('The account changed.')
    }
    return changeVault(async () => {
      const current = () => epoch === generation && !signal?.aborted
      if (!current()) throw new Error('The account changed.')
      const previous = tokens?.refresh
      if (session.refresh && secureVault()) {
        const encrypted = safeStorage.encryptString(JSON.stringify({ refresh: session.refresh, user: data.id }))
        await writeAtomic(vault, encrypted, { canPublish() {
          if (!current()) return false
          if (login) login.committing = true
          return true
        } })
      }
      if (!current()) throw new Error('The account changed.')
      if (login) {
        generation++
        refresh = undefined
        if (previous && previous !== session.refresh) void revoke(previous)
      }
      tokens = session
      identity = { id: data.id, email: data.email, displayName: data.displayName }
      lastError = undefined
      if (!login) publish()
      return session
    })
  }

  function renew(force = false) {
    if (!force && tokens?.access && tokens.expires > Date.now() + 30000) return Promise.resolve(tokens)
    if (refresh) return refresh
    if (!tokens?.refresh) return Promise.reject(new Error('Sign in to Chorono.'))
    const epoch = generation
    const saved = tokens
    const owner = identity?.id ?? saved.user
    const request = (linked(saved.refresh)
      ? desktopAuth('/refresh', { refreshToken: saved.refresh }).then(readSession)
      : legacyRefresh(saved.refresh))
      .then(session => apply({ ...session, refresh: session.refresh || saved.refresh }, epoch, owner))
      .catch(async error => {
        if (epoch === generation && error.invalid) {
          generation++
          tokens = identity = undefined
          publish()
          await clearVault()
        }
        throw error
      }).finally(() => { if (refresh === request) refresh = undefined })
    refresh = request
    return request
  }

  /** Check for a saved session before asking macOS for the app's encryption key. */
  function restore() {
    return initialized ??= (async () => {
      const epoch = generation
      try {
        const encrypted = await readFile(vault)
        if (!encrypted.length || generation !== epoch || !secureVault()) return
        const data = JSON.parse(safeStorage.decryptString(encrypted))
        if (typeof data.refresh !== 'string' || typeof data.user !== 'string') return
        tokens = data
        await renew()
      } catch { /* An offline or expired session is recoverable at the next request or sign-in. */ }
    })()
  }

  /** Normal login may reuse web cookies. An explicit switch opens a fresh
   * window and leaves the active owner and transfers intact until verified. */
  async function beginLogin(different) {
    await restore()
    if (pending || (!different && identity)) return state()
    if (!different && tokens?.refresh) await renew().catch(() => {})
    if (pending || (!different && identity)) return state()
    const epoch = generation
    const controller = new AbortController()
    const verifier = random()
    const expected = random()
    let redirect
    let attempt
    let used = false
    let timeout
    const browser = createServer(async (req, res) => {
      let target
      try { if (redirect) target = new URL(req.url || '/', redirect) } catch { /* Reject malformed requests. */ }
      if (!target || req.method !== 'GET' || req.headers.host !== new URL(redirect).host || target.pathname !== '/oauth/callback' ||
          used || !equality(target.searchParams.get('state'), expected)) {
        res.writeHead(400).end('Invalid or expired Chorono sign-in request.')
        return
      }
      used = true
      try {
        const code = target.searchParams.get('code')
        if (!attempt || !linkKey.test(code ?? '')) throw new Error('Chorono sign-in was cancelled or declined.')
        const session = await desktopAuth('/exchange', { attempt, code, verifier }, controller.signal).then(readSession)
        if (!linked(session.refresh)) throw new Error('Chorono returned an invalid Editor session.')
        try { await apply(session, epoch, undefined, login) }
        catch (error) { void revoke(session.refresh); throw error }
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer' }).end('Signed in to Chorono. You can close this tab and return to the Editor.')
        focus()
        finish()
      } catch (error) { res.writeHead(400).end('Sign-in did not complete. Return to Chorono Editor and try again.'); finish(error) }
    })
    function finish(error) {
      clearTimeout(timeout)
      controller.abort()
      browser.close()
      if (pending?.finish === finish) { pending = undefined; lastError = error?.message; publish() }
    }
    const cancel = error => { if (!login.committing && pending === login) finish(error) }
    const login = { finish, cancel, signal: controller.signal, committing: false }
    pending = login
    lastError = undefined
    publish()
    timeout = setTimeout(() => cancel(new Error('Chorono sign-in timed out.')), 5 * 60_000)
    try {
      browser.listen(0, '127.0.0.1')
      await once(browser, 'listening')
      redirect = 'http://127.0.0.1:' + browser.address().port + '/oauth/callback'
      const start = await desktopAuth('/start', {
        port: browser.address().port, state: expected, challenge: createHash('sha256').update(verifier).digest('base64url'),
      }, controller.signal)
      if (!start.ok) {
        await start.body?.cancel()
        throw new Error('Chorono sign-in could not start. Try again.')
      }
      attempt = JSON.parse(await bounded(start, 4096)).data?.attempt
      if (!linkKey.test(attempt ?? '')) throw new Error('Chorono returned an invalid sign-in request.')
      const url = new URL('/login', config.web)
      url.searchParams.set('desktop', attempt)
      if (pending !== login) return state()
      if (epoch !== generation) throw new Error('The account changed.')
      if (different) openAlternate({ url: url.href, redirect, signal: controller.signal, cancel })
      else await openBrowser(url.href)
    } catch (error) { finish(error) }
    return state()
  }

  async function signOut() {
    const saved = tokens?.refresh
    generation++
    pending?.finish()
    pending = tokens = identity = refresh = lastError = undefined
    publish()
    await clearVault()
    await revoke(saved)
    return state()
  }

  /** Release a displaced session without revoking the user's browser login. */
  async function revoke(saved) {
    if (saved) try {
      const reply = linked(saved) ? await desktopAuth('/revoke', { refreshToken: saved }, AbortSignal.timeout(4000))
        : await fetcher(config.issuer + '/protocol/openid-connect/revoke', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000),
        body: new URLSearchParams({ client_id: config.client, token: saved, token_type_hint: 'refresh_token' }),
      })
      await reply.body?.cancel()
    } catch { /* Local credentials have already been removed. */ }
  }

  return {
    state, signOut, restore, epoch: () => generation,
    signIn: () => beginLogin(false),
    signInDifferent: () => beginLogin(true),
    cancelSignIn() { pending?.cancel(); return state() },
    stop() { generation++; pending?.finish(); requests.abort() },
    /** Use a fixed API origin and retry one expired bearer request. */
    async request(path, options = {}, expectedUser = identity?.id) {
      if (!/^\/render\/(?:events|capabilities|jobs(?:\/[a-z0-9_-]+)*(?:\/frame_\d{6}\.png|\/frames\.zip|\/video\.mp4)?)$/.test(path) &&
          path !== '/dashboard' && path !== '/activity' && !/^\/search\/(?:projects|assets)\?/.test(path) &&
          !/^\/(?:me|decisions|launch|projects-assets|projects|library)(?:[/?]|$)/.test(path)) throw new Error('Invalid Hub resource.')
      const epoch = generation
      await restore()
      if (epoch !== generation) throw new Error('The account changed.')
      const session = await renew()
      if (expectedUser && identity?.id !== expectedUser) throw new Error('The account changed.')
      const response = await send(path, options, session, epoch)
      if (response.status !== 401) return response
      await response.body?.cancel()
      const retry = await send(path, options, await renew(true), epoch)
      if (retry.status === 401 && generation === epoch) {
        generation++
        tokens = identity = undefined
        lastError = 'Your session expired. Sign in again.'
        publish()
        await clearVault()
      }
      return retry
    },
  }
}

module.exports = { bounded, desktopAccount, production }
