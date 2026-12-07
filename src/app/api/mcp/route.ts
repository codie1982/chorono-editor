import { NextRequest, NextResponse } from 'next/server'
import { pairEditor, pollEditor, answerEditor, disconnect, callEditorTool,
  openClientConnection, getClientConnection, closeClientConnection } from '@/lib/mcp/broker'
import { getLocalToken, tokenEquals } from '@/lib/mcp/storage'
import { LIMITS, MCP_VERSION } from '@/lib/mcp/protocol'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { SourceAccessError } from '@/lib/mcp/source/SourceAccessError'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

function enabled() { return process.env.CHORONO_MCP_ENABLED === '1' }
function localRequest(request: NextRequest) {
  const host = request.headers.get('host') ?? ''
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)) throw new Error('MCP is available only on loopback hosts')
  // Next may normalize request.url to localhost even for a 127.0.0.1 Host.
  const expectedOrigin = new URL(`http://${host}`).origin
  const origin = request.headers.get('origin')
  if (origin && origin !== expectedOrigin) throw new Error('Cross-origin MCP access denied')
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin' && site !== 'none') throw new Error('Cross-site MCP access denied')
  return expectedOrigin
}
function bearer(request: NextRequest) { return request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '' }

export async function GET(request: NextRequest) {
  try {
    localRequest(request)
    if (request.nextUrl.searchParams.get('op') === 'status') return NextResponse.json({ enabled: enabled(), version: MCP_VERSION, editorId: createHash('sha256').update(process.cwd()).digest('hex').slice(0, 16), projectId: createHash('sha256').update(path.resolve(process.env.CHORONO_MCP_PROJECT_DIR ?? path.join(process.cwd(), 'projects'))).digest('hex').slice(0, 16), pid: process.pid }, { headers: { 'Cache-Control': 'no-store' } })
    if (!enabled()) return NextResponse.json({ error: 'MCP disabled; start npm run dev:mcp' }, { status: 404 })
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
 * client operations. The web editor retains its same-origin pairing flow. */
export async function POST(request: NextRequest) {
  try {
    const expectedOrigin = localRequest(request)
    if (!enabled()) return NextResponse.json({ error: 'MCP disabled; start npm run dev:mcp' }, { status: 404 })
    const desktopToken = process.env.CHORONO_DESKTOP_SESSION
    const editorTransport = !desktopToken || tokenEquals(request.headers.get('x-chorono-desktop-session') ?? '', desktopToken)
    const authorization = bearer(request)
    if (!editorTransport && !tokenEquals(authorization, await getLocalToken())) throw new Error('MCP client not authorized')
    const body = await boundedBody(request)
    if (editorTransport) {
      if (body.op === 'pair') {
        if (request.headers.get('origin') !== expectedOrigin) throw new Error('Pairing requires an explicit same-origin editor action')
        await getLocalToken()
        return NextResponse.json(pairEditor(String(body.label ?? 'Chorono editor')))
      }
      if (body.op === 'reply') { answerEditor(body.sessionId, authorization, body.jobId, body.result, body.error, body.errorData); return NextResponse.json({ ok: true }) }
      if (body.op === 'disconnect') { disconnect(body.sessionId, authorization); return NextResponse.json({ ok: true }) }
      if (!tokenEquals(authorization, await getLocalToken())) throw new Error('MCP client not authorized')
    }
    if (body.op === 'connect_client') return NextResponse.json({ ...openClientConnection(String(body.clientName ?? 'MCP client'), body.protocolVersion), protocolVersion: MCP_VERSION }, { headers: { 'Cache-Control': 'no-store' } })
    const connectionToken = request.headers.get('x-chorono-mcp-connection') ?? undefined
    if (body.op === 'close_client') {
      if (connectionToken) closeClientConnection(connectionToken)
      return NextResponse.json({ ok: true })
    }
    if (body.op !== 'call') throw new Error('Unknown MCP operation')
    return NextResponse.json({ result: await callEditorTool(body.name, body.arguments ?? {}, connectionToken ? getClientConnection(connectionToken) : undefined) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof SourceAccessError) return NextResponse.json({ error: error.toJSON() }, { status: 409, headers: { 'Cache-Control': 'no-store' } })
    return NextResponse.json({ error: (error as Error).message }, { status: 400 })
  }
}
