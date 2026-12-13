import { NextResponse, type NextRequest } from 'next/server'
import { desktopMCPEnabled } from './lib/mcp/desktopHost'

/** Limit the packaged editor's fixed loopback origin to its Electron session.
 * A one-way readiness proof lets the launcher distinguish its own server from
 * another process on that port before sending credentials or loading a page.
 * Ordinary web deployments have no desktop session environment variable.
 * External MCP clients can POST to the broker route, which verifies their
 * private bearer credential and reserves pairing and editor replies for Electron.
 */
export async function middleware(request: NextRequest): Promise<NextResponse> {
  const mcp = request.nextUrl.pathname === '/api/mcp'
  if (mcp && !desktopMCPEnabled()) return new NextResponse(null, { status: 404 })
  const token = process.env.CHORONO_DESKTOP_SESSION
  if (!token) return NextResponse.next()
  if (request.headers.get('host') !== process.env.CHORONO_DESKTOP_HOST) {
    return new NextResponse(null, { status: 403 })
  }

  if (request.nextUrl.pathname === '/_chorono/desktop-ready') {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
    const proof = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
    return new NextResponse(proof, { headers: { 'Cache-Control': 'no-store' } })
  }

  if (mcp && request.method === 'POST'
    && /^Bearer [a-f0-9]{64}$/.test(request.headers.get('authorization') ?? '')) {
    return NextResponse.next()
  }

  return request.headers.get('x-chorono-desktop-session') === token
    ? NextResponse.next()
    : new NextResponse(null, { status: 403 })
}
