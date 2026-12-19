import { browserLogin, SessionExpired } from './browserLogin'

export type EditorRequest = (path: string, init: RequestInit) => Promise<Response>
type Profile = { id:string; email:string; displayName:string }
type Status = { profile:Profile | null; signingIn:boolean; error?:string; request?:EditorRequest }
const guest: Status = { profile:null, signingIn:false }

/** One account per Editor tab. Panel lifetimes never own login or refresh.
 * A request belongs to the session that created it, even after a switch. */
export function createWebAccount(login = browserLogin) {
  const listeners = new Set<() => void>()
  let state = guest
  let current: AbortController | undefined
  let revoke: (() => Promise<void>) | undefined

  /** Publish a fresh immutable snapshot for React's external store. */
  function publish(next: Status) {
    state = next
    listeners.forEach(listener => listener())
  }

  /** Invalidate all pending requests before notifying subscribers. */
  function clear(error?: string) {
    current?.abort()
    current = undefined
    revoke = undefined
    publish({ ...guest, error })
  }

  /** Start only in response to a user gesture. Verify the same profile as
   * Desktop Home before publishing an authenticated request function. */
  async function signIn() {
    if (current) return
    const controller = new AbortController()
    current = controller
    const { signal } = controller
    publish({ profile:null, signingIn:true })
    try {
      const session = await login(signal)
      signal.throwIfAborted()
      revoke = session.revoke

      /** Authorize only the Editor profile and render relay. Abort both SSE
       * and ordinary HTTP requests on logout. Retry one expired credential. */
      const request: EditorRequest = async (path, init) => {
        const me = path === '/api/editor/account/me'
        if ((!me && !/^\/api\/server-render\/[a-z0-9_./-]+$/.test(path)) || path.includes('..')) throw Error('Invalid Editor resource.')
        const combined = init.signal ? AbortSignal.any([signal, init.signal]) : signal
        const send = (token: string) => {
          combined.throwIfAborted()
          const headers = new Headers(init.headers)
          headers.set('Authorization', 'Bearer ' + token)
          headers.set('X-Chorono-Editor', me ? 'account' : 'render')
          return fetch(path, { ...init, headers, signal:combined, credentials:'omit', cache:'no-store', redirect:'error' })
        }
        try {
          combined.throwIfAborted()
          const access = await session.access()
          let response = await send(access)
          if (response.status === 401) {
            await response.body?.cancel()
            combined.throwIfAborted()
            response = await send(await session.access(access))
            if (response.status === 401) {
              await response.body?.cancel()
              throw new SessionExpired()
            }
          }
          combined.throwIfAborted()
          return response
        } catch (error) {
          if (error instanceof SessionExpired && current === controller) clear(error.message)
          throw error
        }
      }
      const response = await request('/api/editor/account/me', { signal:AbortSignal.timeout(12000) })
      if (!response.ok) throw Error('This account could not be verified.')
      const { data } = await response.json()
      signal.throwIfAborted()
      if (!data || typeof data.id !== 'string' || !data.id) throw Error('Invalid Editor profile.')
      publish({ profile:{ id:data.id, email:data.email, displayName:data.displayName }, signingIn:false, request })
    } catch (error) {
      if (current !== controller) return
      const release = revoke
      clear(error instanceof Error ? error.message : 'Sign-in failed.')
      await release?.().catch(() => {})
    }
  }

  /** A local sign-out takes effect immediately, even if revocation fails. */
  async function signOut() {
    const release = revoke
    clear()
    try { await release?.() }
    catch { if (!current) publish({ ...guest, error:'Signed out locally. Could not revoke the Editor link.' }) }
  }

  return {
    snapshot: () => state, serverSnapshot: () => guest, signIn, signOut,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export const webAccount = createWebAccount()
