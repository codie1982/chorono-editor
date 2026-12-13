import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NextRequest } from 'next/server'
import { middleware } from '@/middleware'
import { GET, POST } from '@/app/api/mcp/route'
import { disconnect } from '../broker'
import { MCP_VERSION } from '../protocol'
import { getLocalToken } from '../storage'

afterEach(() => vi.unstubAllEnvs())
const req = (headers: Record<string,string> = {}, body?: unknown) => new NextRequest('http://localhost:2000/api/mcp?op=status', { method: body ? 'POST' : 'GET', headers: { host:'127.0.0.1:2000', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) })
describe('local MCP HTTP boundary', () => {
  it.each(['0', '1'])('rejects all web operations before touching storage with legacy flag %s', async flag => {
    const state = await mkdtemp(join(tmpdir(), 'chorono-web-mcp-'))
    vi.stubEnv('CHORONO_MCP_ENABLED', flag)
    vi.stubEnv('CHORONO_DESKTOP_SESSION', undefined)
    vi.stubEnv('CHORONO_MCP_STATE_DIR', state)
    const headers = { 'Content-Type': 'application/json', origin: 'http://127.0.0.1:2000' }
    try {
      const poll = req()
      poll.nextUrl.searchParams.delete('op')
      for (const request of [req(), poll]) {
        expect((await middleware(request)).status).toBe(404)
        const response = await GET(request)
        expect(response.status).toBe(404)
        expect(await response.text()).toBe('')
      }
      for (const op of ['pair', 'reply', 'disconnect', 'connect_client', 'call', 'close_client']) {
        const request = req(headers, { op })
        expect((await middleware(request)).status).toBe(404)
        expect((await POST(request)).status).toBe(404)
      }
      expect(await readdir(state)).toEqual([])
    } finally { await rm(state, { recursive: true, force: true }) }
  })
  it('keeps Electron pairing private while accepting an authenticated local MCP client', async () => {
    const state = await mkdtemp(join(tmpdir(), 'chorono-desktop-mcp-'))
    const desktopToken = 'd'.repeat(64)
    vi.stubEnv('CHORONO_MCP_ENABLED', '1')
    vi.stubEnv('CHORONO_DESKTOP_SESSION', desktopToken)
    vi.stubEnv('CHORONO_DESKTOP_HOST', '127.0.0.1:2000')
    vi.stubEnv('CHORONO_MCP_STATE_DIR', state)
    vi.stubEnv('CHORONO_MCP_PROJECT_DIR', join(state, 'projects'))
    try {
      const editorHeaders = { 'Content-Type': 'application/json', origin: 'http://127.0.0.1:2000' }
      const privateHeaders = { 'x-chorono-desktop-session': desktopToken }
      expect(await (await GET(req(privateHeaders))).json()).toEqual({ enabled: true, version: MCP_VERSION })
      expect((await GET(req())).status).toBe(403)
      const rejectedHeaders: Record<string, string>[] = [
        { host: '127.0.0.1:2001' }, { host: 'evil.example' }, { origin: 'http://evil.example' }, { 'sec-fetch-site': 'cross-site' },
      ]
      for (const headers of rejectedHeaders) {
        expect((await GET(req({ ...privateHeaders, ...headers }))).status).toBe(403)
      }
      expect((await POST(req({ ...privateHeaders, 'Content-Type': 'application/json' }, { op: 'pair' }))).status).toBe(400)
      const pairRequest = req({ ...editorHeaders, 'x-chorono-desktop-session': desktopToken }, { op: 'pair' })
      expect((await middleware(pairRequest)).status).toBe(200)
      const pair = await (await POST(pairRequest)).json()
      expect(pair.id).toEqual(expect.any(String))
      try {
        const clientHeaders = { 'Content-Type': 'application/json', authorization: `Bearer ${await getLocalToken()}` }
        expect((await middleware(req())).status).toBe(403)
        expect((await middleware(req(clientHeaders))).status).toBe(403)
        const forged = req({ ...clientHeaders, authorization: `Bearer ${'b'.repeat(64)}` }, { op: 'connect_client' })
        expect((await POST(forged)).status).toBe(400)
        expect((await POST(req({ ...clientHeaders, ...editorHeaders }, { op: 'pair' }))).status).toBe(400)
        expect((await POST(req(clientHeaders, { op: 'disconnect', sessionId: pair.id }))).status).toBe(400)
        expect((await POST(req(clientHeaders, { op: 'reply', sessionId: pair.id }))).status).toBe(400)
        for (const op of ['call', 'close_client']) {
          const missing = await POST(req(clientHeaders, { op, name: 'list_sessions' }))
          expect(missing.status).toBe(409)
          expect((await missing.json()).error.code).toBe('CLIENT_CONNECTION_REQUIRED')
        }
        const connect = req(clientHeaders, { op: 'connect_client', protocolVersion: MCP_VERSION })
        expect((await middleware(connect)).status).toBe(200)
        const connection = await (await POST(connect)).json()
        expect(connection.connectionToken).toMatch(/^[a-f0-9]{64}$/)
        const headers = { ...clientHeaders, 'x-chorono-mcp-connection': connection.connectionToken }
        try {
          const listed = await (await POST(req(headers, { op: 'call', name: 'list_sessions' }))).json()
          expect(listed.result.sessions).toEqual(expect.arrayContaining([expect.objectContaining({ id: pair.id })]))
        } finally {
          await POST(req(headers, { op: 'close_client' }))
        }
      } finally {
        disconnect(pair.id, pair.token)
      }
    } finally {
      await rm(state, { recursive: true, force: true })
    }
  })

  it('disables the bridge unless explicitly enabled', async () => {
    vi.stubEnv('CHORONO_MCP_ENABLED','0')
    expect((await POST(req({'Content-Type':'application/json'},{op:'call',name:'list_sessions'}))).status).toBe(404)
  })
})
