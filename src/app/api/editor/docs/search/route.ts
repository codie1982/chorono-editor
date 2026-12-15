import { docsQueryLimit, docsResultLimit, readPublishedGuides } from '@/lib/editor/docs/search'
import { BoundedBinaryReader } from '@/lib/resources/io'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'no-store' }

/** Proxy only a query and fixed result count for the authenticated desktop
 * session. The local session header and cookies never travel to Chorono Server.
 * Cancellation, timeout and invalid responses leave bundled guides available. */
export async function GET(request: Request): Promise<Response> {
  if (!process.env.CHORONO_DESKTOP_SESSION) return new Response(null, { status: 404, headers })
  const terms = new URL(request.url).searchParams.getAll('q')
  const query = terms[0]?.trim() ?? ''
  if (terms.length !== 1 || query.length < 2 || query.length > docsQueryLimit || /[\u0000-\u001f\u007f]/.test(query))
    return new Response(null, { status: 400, headers })

  const origin = process.env.CHORONO_DEV_EDITOR_FEED_ORIGIN || 'https://api.chorono.com'
  const url = new URL('/api/v1/docs/search', origin)
  url.searchParams.set('q', query)
  url.searchParams.set('limit', String(docsResultLimit))
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(4500)])
  try {
    const response = await fetch(url, {
      signal, cache: 'no-store', redirect: 'error', credentials: 'omit',
      headers: { Accept: 'application/json', 'User-Agent': 'Chorono Editor' },
    })
    const bytes = await new BoundedBinaryReader({ maxBytes: 128 * 1024 }).readResponse(response, { signal })
    try {
      const guides = readPublishedGuides(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.buffer)))
      return Response.json({ guides }, { headers })
    } finally { bytes.release() }
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
