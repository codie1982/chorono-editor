import type { NextRequest } from 'next/server'

export const dynamic = 'force-dynamic'
const api = 'https://api.chorono.com/api/v1/'
const issuer = 'https://api-auth.tinnten.com/realms/chorono-realm/protocol/openid-connect/'

/** Only Editor account operations. Use the same verified /me and login grants
 * as Hub. No cookies, user-selected upstream URLs or caller identity headers. */
async function relay(req: NextRequest, { params: { action } }: { params: { action: string } }) {
  const origin = req.headers.get('origin')
  const profile = req.method === 'GET' && action === 'me'
  const grant = req.method === 'POST' && /^(start|exchange|refresh|revoke|token)$/.test(action)
  if (req.headers.get('x-chorono-editor') !== 'account' || (origin && !origin.endsWith('://' + req.headers.get('host'))) ||
      (!profile && !grant)) return new Response(null, { status: 403 })
  const headers = new Headers()
  if (profile) {
    const token = req.headers.get('authorization') || ''
    if (!/^Bearer [A-Za-z0-9_.-]{1,16000}$/.test(token)) return new Response(null, { status: 401 })
    headers.set('authorization', token)
  } else {
    if (!req.body || !Number(req.headers.get('content-length'))) return new Response(null, { status: 400 })
    if (Number(req.headers.get('content-length')) > 16384) return new Response(null, { status: 413 })
    headers.set('content-type', action === 'token' ? 'application/x-www-form-urlencoded' : 'application/json')
  }
  const url = profile ? api + 'desktop-hub/me' : action === 'token' ? issuer + 'token' : api + 'desktop-auth/' + action
  const options: RequestInit & { duplex: 'half' } = { method: req.method, headers, redirect: 'error', cache: 'no-store',
    signal: req.signal, body: profile ? null : req.body, duplex: 'half' }
  const upstream = await fetch(url, options)
  return new Response(upstream.body, { status: upstream.status, headers: {
    'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  } })
}
export { relay as GET, relay as POST }
