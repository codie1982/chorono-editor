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
}
const random = () => randomBytes(32).toString('base64url')
const equality = (a, b) => typeof a === 'string' && a.length === b.length &&
  Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** Read a response under a decoded size limit, including chunked responses. */
async function bounded(response, limit) {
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
    }
    return Buffer.concat(chunks, size)
  } finally { reader.releaseLock() }
}

/** Own the OS-browser OAuth transaction and token storage in Electron main.
 * The renderer receives only profile and status, never codes or tokens. */
function desktopAccount({ profile, safeStorage, openBrowser, focus, changed = () => {}, configuration = production, fetcher = fetch }) {
  const vault = join(profile, 'chorono-hub-session')
  const config = { ...configuration }
  let tokens, identity, refresh, pending, generation = 0, lastError, forceAccount = false
  let initialized
  const requests = new AbortController()
  const secureVault = () => safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text'
  const state = () => ({ profile: identity ?? null, signingIn: Boolean(pending), error: lastError })
  const publish = () => changed(state())

  async function exchange(fields, signal) {
    const response = await fetcher(config.issuer + '/protocol/openid-connect/token', {
      method: 'POST', redirect: 'error', signal: signal ?? AbortSignal.timeout(12000),
      body: new URLSearchParams({ ...fields, client_id: config.client }),
    })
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
    const response = await fetcher(config.api + path, {
      ...options, redirect: 'error',
      signal: AbortSignal.any([options.signal ?? AbortSignal.timeout(90000), requests.signal]),
      headers: { ...options.headers, Authorization: 'Bearer ' + session.access },
    })
    if (epoch !== generation) { await response.body?.cancel(); throw new Error('The account changed.') }
    return response
  }

  async function apply(session, epoch, expectedUser, signal) {
    const result = await send('/me', { signal: signal ?? AbortSignal.timeout(12000) }, session, epoch)
    if (!result.ok) {
      await result.body?.cancel()
      throw Object.assign(new Error('This account could not be verified.'), { invalid: result.status === 401 })
    }
    const data = JSON.parse(await bounded(result, 16384)).data
    if (epoch !== generation || typeof data?.id !== 'string' || !data.id || (expectedUser && data.id !== expectedUser)) {
      throw new Error('The account changed.')
    }
    if (session.refresh && secureVault()) await writeAtomic(vault, safeStorage.encryptString(JSON.stringify({ refresh: session.refresh, user: data.id })), {
      canPublish: () => epoch === generation,
    })
    if (epoch !== generation) throw new Error('The account changed.')
    tokens = session
    identity = { id: data.id, email: data.email, displayName: data.displayName }
    lastError = undefined
    publish()
    return session
  }

  function renew(force = false) {
    if (!force && tokens?.access && tokens.expires > Date.now() + 30000) return Promise.resolve(tokens)
    if (refresh) return refresh
    if (!tokens?.refresh) return Promise.reject(new Error('Sign in to Chorono.'))
    const epoch = generation
    const saved = tokens
    const owner = identity?.id ?? saved.user
    const request = exchange({ grant_type: 'refresh_token', refresh_token: saved.refresh })
      .then(session => apply({ ...session, refresh: session.refresh || saved.refresh }, epoch, owner))
      .catch(async error => {
        if (epoch === generation && error.invalid) { tokens = identity = undefined; await rm(vault, { force: true }); publish() }
        throw error
      }).finally(() => { if (refresh === request) refresh = undefined })
    refresh = request
    return request
  }

  function restore() {
    return initialized ??= (async () => {
      if (!secureVault()) return
      try {
        const encrypted = await readFile(vault)
        const data = JSON.parse(safeStorage.decryptString(encrypted))
        if (typeof data.refresh !== 'string' || typeof data.user !== 'string') return
        tokens = data
        await renew()
      } catch { /* An offline or expired session is recoverable at the next request or sign-in. */ }
    })()
  }

  async function signIn() {
    await restore()
    if (pending || identity) return state()
    const epoch = ++generation
    const controller = new AbortController()
    const verifier = random()
    const expected = random()
    let redirect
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
        if (!code || code.length > 4096) throw new Error('Chorono sign-in was cancelled or declined.')
        const session = await exchange({ grant_type: 'authorization_code', redirect_uri: redirect, code, code_verifier: verifier },
          AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]))
        await apply(session, epoch, undefined, controller.signal)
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
    pending = { finish }
    lastError = undefined
    publish()
    timeout = setTimeout(() => finish(new Error('Chorono sign-in timed out.')), 180000)
    try {
      browser.listen(0, '127.0.0.1')
      await once(browser, 'listening')
      redirect = 'http://127.0.0.1:' + browser.address().port + '/oauth/callback'
      const url = new URL(config.issuer + '/protocol/openid-connect/auth')
      url.search = new URLSearchParams({
        client_id: config.client, response_type: 'code', redirect_uri: redirect, scope: 'openid profile email',
        ...(forceAccount && { prompt: 'login' }), state: expected, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      })
      if (epoch === generation && pending) await openBrowser(url.href)
    } catch (error) { finish(error) }
    return state()
  }

  async function signOut() {
    const saved = tokens?.refresh
    forceAccount = true
    generation++
    pending?.finish()
    pending = tokens = identity = refresh = lastError = undefined
    await rm(vault, { force: true })
    publish()
    if (saved) try {
      const reply = await fetcher(config.issuer + '/protocol/openid-connect/revoke', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000),
        body: new URLSearchParams({ client_id: config.client, token: saved, token_type_hint: 'refresh_token' }),
      })
      await reply.body?.cancel()
    } catch { /* Local credentials have already been removed. */ }
    return state()
  }

  return {
    state, signIn, signOut, restore,
    stop() { generation++; pending?.finish(); requests.abort() },
    /** Use a fixed API origin and retry one expired bearer request. */
    async request(path, options = {}, expectedUser = identity?.id) {
      if (!/^\/(?:me|projects-assets|projects|library)(?:[/?]|$)/.test(path)) throw new Error('Invalid Hub resource.')
      await restore()
      const epoch = generation
      const session = await renew()
      if (expectedUser && identity?.id !== expectedUser) throw new Error('The account changed.')
      const response = await send(path, options, session, epoch)
      if (response.status !== 401) return response
      await response.body?.cancel()
      return send(path, options, await renew(true), epoch)
    },
  }
}

module.exports = { bounded, desktopAccount, production }
