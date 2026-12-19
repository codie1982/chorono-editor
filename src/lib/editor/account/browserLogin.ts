const client = 'chorono-editor-desktop'
const authUrl = 'https://api-auth.tinnten.com/realms/chorono-realm/protocol/openid-connect/auth'
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...Array.from(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)))
type Credentials = { access_token: string; expires_in: number; refresh_token?: string }
const relayPath = '/api/editor/account/'

/** A rejected grant invalidates the account. Transient errors remain retryable. */
export class SessionExpired extends Error {
  constructor() { super('Sign in to Chorono again.') }
}

/** A local Editor uses the Desktop Web approval. A hosted Editor needs an
 * allowlisted public Keycloak redirect. Credentials are scoped to this tab. */
export async function browserLogin(signal: AbortSignal) {
  const local = location.protocol === 'http:' && ['127.0.0.1','localhost'].includes(location.hostname)
  const callback = (local ? 'http://127.0.0.1:' + location.port : location.origin) + '/oauth/callback'
  if (!window.isSecureContext) throw Error('Sign-in requires HTTPS or a local Editor.')
  const popup = window.open('about:blank', '_blank', 'popup,width=570,height=740')
  if (!popup) throw Error('Allow the Chorono sign-in window, then try again.')
  const verifier = random(), state = random()
  const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  /** Send only the grant required for this session. */
  async function grant(path: string, payload: Record<string, string | number>) {
    const response = await fetch(relayPath + path, { method: 'POST', signal, cache:'no-store', credentials:'omit', redirect:'error',
      headers: { 'X-Chorono-Editor': 'account' },
      body: path === 'token' ? new URLSearchParams(payload as Record<string,string>) : JSON.stringify(payload) })
    if (response.status === 400 || response.status === 401) throw new SessionExpired()
    if (!response.ok) throw Error('Chorono sign-in is temporarily unavailable.')
    return response.json()
  }
  let session: Credentials
  try {
    const attempt = local ? (await grant('start', { state, challenge, port: Number(location.port) })).data.attempt : ''
    const target = local ? 'https://www.chorono.com/login?desktop=' + encodeURIComponent(attempt)
      : authUrl + '?' + new URLSearchParams({ response_type:'code', client_id:client, state, redirect_uri:callback,
        scope:'openid profile email', code_challenge:challenge, code_challenge_method:'S256' })
    signal.throwIfAborted()
    const code = await new Promise<string>((resolve, reject) => {
      const timer = setInterval(() => { if (popup.closed) stop() }, 500)
      const timeout = setTimeout(stop, 300000)
      function stop(code?: unknown) {
        clearTimeout(timeout); clearInterval(timer)
        window.removeEventListener('message', receive)
        signal.removeEventListener('abort', cancel)
        if (typeof code === 'string' && code) resolve(code)
        else reject(Error('Chorono sign-in cancelled.'))
      }
      function cancel() { stop() }
      function receive(event: MessageEvent) {
        if (event.source === popup && event.origin === new URL(callback).origin && event.data?.state === state) stop(event.data.code)
      }
      window.addEventListener('message', receive)
      signal.addEventListener('abort', cancel, { once:true })
      popup.location.href = target
    })
    session = local ? await grant('exchange', { attempt, code, verifier })
      : await grant('token', { grant_type:'authorization_code', client_id:client, code, code_verifier:verifier, redirect_uri:callback })
  } finally { popup.close() }
  let until = Date.now() + session.expires_in * 1000
  let pending: Promise<void> | undefined

  /** Refresh once even when several consumers receive a 401 for the same access token. */
  async function access(rejected?: string) {
    signal.throwIfAborted()
    if (rejected === session.access_token || Date.now() + 30000 >= until) {
      const refresh = session.refresh_token
      if (!refresh) throw new SessionExpired()
      pending ??= (local ? grant('refresh', { refreshToken:refresh })
        : grant('token', { client_id:client, grant_type:'refresh_token', refresh_token:refresh }))
        .then(next => {
          session = { ...session, ...next }
          until = Date.now() + session.expires_in * 1000
        }).finally(() => { pending = undefined })
      await pending
    }
    signal.throwIfAborted()
    if (!session.access_token || !Number.isFinite(until)) throw new SessionExpired()
    return session.access_token
  }

  /** Revoke just this Editor link. The user's Chorono website stays signed in. */
  async function revoke() {
    if (!local || !session.refresh_token) return
    const response = await fetch(relayPath + 'revoke', { method:'POST', cache:'no-store', credentials:'omit',
      headers:{ 'X-Chorono-Editor':'account' }, body:JSON.stringify({ refreshToken:session.refresh_token }),
      signal:AbortSignal.timeout(5000), redirect:'error' })
    if (!response.ok) throw Error('Could not revoke the Editor session.')
  }
  return { access, revoke }
}
