import { NextRequest, NextResponse } from 'next/server'
import { pairEditor, pollEditor, answerEditor, disconnect, callEditorTool,
  openClientConnection, getClientConnection, closeClientConnection } from '@/lib/mcp/broker'
import { getLocalToken, readLocalToken, tokenEquals } from '@/lib/mcp/storage'
import { desktopMCPEnabled } from '@/lib/mcp/desktopHost'
import { LIMITS, MCP_VERSION } from '@/lib/mcp/protocol'
import { SourceAccessError } from '@/lib/mcp/source/SourceAccessError'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** Check the window's launch credential independently of the STDIO profile. */
function fromEditor(request: NextRequest) {
  const session = process.env.CHORONO_DESKTOP_SESSION
  return !!session && tokenEquals(request.headers.get('x-chorono-desktop-session') ?? '', session)
}
function localRequest(request: NextRequest) {
  const host = request.headers.get('host') ?? ''
  if (host !== process.env.CHORONO_DESKTOP_HOST) throw new Error('Unexpected desktop host')
  // Next may normalize request.url to localhost even for a 127.0.0.1 Host.
  const expectedOrigin = new URL(`http://${host}`).origin
  const origin = request.headers.get('origin')
  if (origin && origin !== expectedOrigin) throw new Error('Cross-origin MCP access denied')
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin' && site !== 'none') throw new Error('Cross-site MCP access denied')
  return expectedOrigin
}
function bearer(request: NextRequest) { return request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '' }

/** Only the private editor window may query status or wait for work. */
export async function GET(request: NextRequest) {
  if (!desktopMCPEnabled()) return new NextResponse(null, { status: 404 })
  try {
    localRequest(request)
    if (!fromEditor(request)) return new NextResponse(null, { status: 403 })
    if (request.nextUrl.searchParams.get('op') === 'status') return NextResponse.json({ enabled: true, version: MCP_VERSION }, { headers: { 'Cache-Control': 'no-store' } })
    const sessionId = request.nextUrl.searchParams.get('sessionId')
    if (!sessionId) throw new Error('Missing editor session id')
    return NextResponse.json({ job: await pollEditor(sessionId, bearer(request), request.signal) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) { return NextResponse.json({ error: (error as Error).message }, { status: 403 }) }
}

async function boundedBody(request: NextRequest) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new Error('application/json required')
  const reader = request.body?.getReader()
  if (!reader) throw new Error('Request body required')
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if ((size += value.length) > LIMITS.requestBytes) { await reader.cancel(); throw new Error('MCP payload limit exceeded') }
    chunks.push(value)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/** Accept explicit pairing and transport replies from the editor window.
 * Desktop STDIO clients authenticate with the profile token and may only use
 * client operations. Web deployments never read the request body or profile. */
export async function POST(request: NextRequest) {
  if (!desktopMCPEnabled()) return new NextResponse(null, { status: 404 })
  try {
    const expectedOrigin = localRequest(request)
    const editorTransport = fromEditor(request)
    const authorization = bearer(request)
    if (!editorTransport && (!authorization || !tokenEquals(authorization, await readLocalToken()))) throw new Error('MCP client not authorized')
    const body = await boundedBody(request)
    if (editorTransport) {
      if (body.op === 'pair') {
        if (request.headers.get('origin') !== expectedOrigin) throw new Error('Pairing requires an explicit same-origin editor action')
        await getLocalToken()
        return NextResponse.json(pairEditor(String(body.label ?? 'Chorono editor')))
      }
      if (body.op === 'reply') { answerEditor(body.sessionId, authorization, body.jobId, body.result, body.error, body.errorData); return NextResponse.json({ ok: true }) }
      if (body.op === 'disconnect') { disconnect(body.sessionId, authorization); return NextResponse.json({ ok: true }) }
      throw new Error('Unknown editor operation')
    }
    if (body.op === 'connect_client') return NextResponse.json({ ...openClientConnection(String(body.clientName ?? 'MCP client'), body.protocolVersion), protocolVersion: MCP_VERSION }, { headers: { 'Cache-Control': 'no-store' } })
    const connectionToken = request.headers.get('x-chorono-mcp-connection') ?? undefined
    if (body.op === 'close_client') {
      if (!connectionToken) throw new SourceAccessError('CLIENT_CONNECTION_REQUIRED')
      closeClientConnection(connectionToken)
      return NextResponse.json({ ok: true })
    }
    if (body.op !== 'call') throw new Error('Unknown MCP operation')
    return NextResponse.json({ result: await callEditorTool(body.name, body.arguments ?? {}, getClientConnection(connectionToken)) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof SourceAccessError) return NextResponse.json({ error: error.toJSON() }, { status: 409, headers: { 'Cache-Control': 'no-store' } })
    return NextResponse.json({ error: (error as Error).message }, { status: 400 })
  }
}
