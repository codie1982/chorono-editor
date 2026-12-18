import type { NextRequest } from 'next/server'

export const dynamic = 'force-dynamic'
const api = 'https://api.chorono.com/api/v1/'
const issuer = 'https://api-auth.tinnten.com/realms/chorono-realm/protocol/openid-connect/'
const methods: Record<string, RegExp> = {
  GET: /^(?:events|capabilities|jobs(?:\/[a-f0-9-]{36}(?:\/frames\/\d{1,4}|\/artifacts\/(?:frame_\d{6}\.png|frames\.zip|video\.mp4))?)?)$/,
  POST: /^jobs(?:\/[a-f0-9-]{36}\/(?:submit|cancel))?$/,
  PUT: /^jobs\/[a-f0-9-]{36}\/inputs\/0$/,
}

/** Same-origin relay. Stream uploads, SSE and files, without cookies, redirects
 * or caller-controlled hosts. Authorization always belongs to the caller. */
async function relay(req: NextRequest, { params }: { params: { path: string[] } }) {
  const path = params.path.join('/')
  const login = /^(start|exchange|refresh|token)$/.test(path) && req.method === 'POST'
  const origin = req.headers.get('origin')
  if (req.headers.get('x-chorono-editor') !== 'render' || (origin && !origin.endsWith('://' + req.headers.get('host'))) ||
      (!login && !methods[req.method]?.test(path))) return new Response(null, { status: 403 })
  const headers = new Headers()
  if (!login) {
    const bearer = req.headers.get('authorization') || ''
    if (!/^Bearer [A-Za-z0-9_.-]{1,16384}$/.test(bearer)) return new Response(null, { status: 401 })
    headers.set('authorization', bearer)
    for (const key of ['idempotency-key','last-event-id','accept']) {
      const value = req.headers.get(key)
      if (value) headers.set(key, value)
    }
  }
  const input = req.method === 'PUT'
  const size = Number(req.headers.get('content-length') || 0)
  // Node can present an empty stream for bodyless submit and cancel commands.
  const payload = login || input || (path === 'jobs' && req.method === 'POST')
  if (!payload && size !== 0) return new Response(null, { status: 400 })
  if (payload) {
    if (!req.body || !Number.isSafeInteger(size) || size < 1 || size > (input ? 256 * 1024 ** 2 : 16384)) return new Response(null, { status: 413 })
    headers.set('content-type', input ? 'application/octet-stream' : path === 'token' ? 'application/x-www-form-urlencoded' : 'application/json')
    headers.set('content-length', String(size))
  }
  const url = path === 'token' ? issuer + 'token' : api + (login ? 'desktop-auth/' : 'render/') + path
  const options: RequestInit & { duplex: 'half' } = { method: req.method, headers, redirect: 'error', cache: 'no-store',
    signal: req.signal, body: payload ? req.body : null, duplex: 'half' }
  const upstream = await fetch(url, options)
  return new Response(upstream.body, { status: upstream.status, headers: {
    'Content-Type': upstream.headers.get('content-type') || 'application/octet-stream',
    'Cache-Control': 'private, no-store, no-transform', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff',
  } })
}
export { relay as GET, relay as PUT, relay as POST }
