import { afterEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET, POST } from '@/app/api/editor/account/[action]/route'
import { browserTransport, RenderClient } from '@/lib/model3d/render/server/client'
import { createWebAccount } from './webAccount'
import { SessionExpired } from './browserLogin'

const profile = { id:'owner', email:'owner@example.test', displayName:'Example' }
const signal = new AbortController().signal
const url = '/api/editor/account/me'

afterEach(() => vi.unstubAllGlobals())

it('reuses one /me-verified login across panels, jobs, SSE and retries, then invalidates all old transports',async () => {
  let key = 'first'
  const session = { access:vi.fn(async (rejected?:string) => { if (rejected) key = 'renewed'; return key }), revoke:vi.fn(async () => {}) }
  const login = vi.fn(async () => session)
  const account = createWebAccount(login)
  const upstream = vi.fn(async (path:string,init:RequestInit) => {
    if (path === url) return Response.json({data:profile})
    if (path.endsWith('/jobs') && new Headers(init.headers).get('authorization') === 'Bearer first') return new Response(null,{status:401})
    return Response.json([])
  })
  vi.stubGlobal('fetch',upstream)
  await Promise.all([account.signIn(),account.signIn()])
  expect(account.snapshot().profile).toEqual(profile)
  const first = new RenderClient(browserTransport(account.snapshot().request!))
  await first.jobs(signal)
  await account.signIn()
  const second = new RenderClient(browserTransport(account.snapshot().request!))
  await second.request('/events',signal,{cursor:'cursor'})
  expect(login).toHaveBeenCalledOnce()
  expect(upstream.mock.calls.map(([path])=>path)).toEqual([url,'/api/server-render/jobs','/api/server-render/jobs','/api/server-render/events'])
  expect(upstream.mock.calls.map(([,init])=>new Headers(init.headers).get('authorization'))).toEqual(['Bearer first','Bearer first','Bearer renewed','Bearer renewed'])
  const stream = upstream.mock.calls[3][1]
  expect(new Headers(stream.headers).get('last-event-id')).toBe('cursor')
  await expect(account.snapshot().request!('https://other.example/',{})).rejects.toThrow('Invalid')
  await account.signOut()
  expect(stream.signal?.aborted).toBe(true)
  expect(session.revoke).toHaveBeenCalledOnce()
  expect(account.snapshot().profile).toBeNull()
  await account.signIn()
  await expect(first.jobs(signal)).rejects.toThrow()
  expect(upstream).toHaveBeenCalledTimes(5)
})

it('clears an expired Editor account, keeps it on a pilot denial and never silently opens login',async () => {
  const login = vi.fn(async () => ({
    access:async (rejected?:string) => { if (rejected) throw new SessionExpired(); return 'current' },
    revoke:async () => {},
  }))
  const account = createWebAccount(login)
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json({data:profile}))
    .mockResolvedValueOnce(new Response(null,{status:403})).mockResolvedValueOnce(new Response(null,{status:401})))
  await account.signIn()
  const client = new RenderClient(browserTransport(account.snapshot().request!))
  await expect(client.jobs(signal)).rejects.toMatchObject({status:403})
  expect(account.snapshot().profile).toEqual(profile)
  await expect(client.jobs(signal)).rejects.toThrow(/Sign in/)
  expect(account.snapshot().profile).toBeNull()
  expect(login).toHaveBeenCalledOnce()
})

it('never publishes a late login or a credential without a verified Editor profile',async () => {
  const session = { access:async () => 'key', revoke:vi.fn(async () => {}) }
  const account = createWebAccount(async () => session)
  const upstream = vi.fn(async () => Response.json({data:{}}))
  vi.stubGlobal('fetch',upstream)
  const pending = account.signIn()
  await account.signOut()
  await pending
  expect(upstream).not.toHaveBeenCalled()
  await account.signIn()
  expect(account.snapshot().request).toBeUndefined()
  expect(account.snapshot().profile).toBeNull()
  expect(session.revoke).toHaveBeenCalledOnce()
})

it('only routes profile reads to desktop-hub/me, without forwarding cookies or owner hints',async () => {
  const upstream = vi.fn(async (_url:string,_init:RequestInit) => Response.json({data:profile}))
  vi.stubGlobal('fetch',upstream)
  const headers = { host:'editor.example', origin:'https://editor.example', 'X-Chorono-Editor':'account',
    authorization:'Bearer example', cookie:'other', 'X-Chorono-Owner':'other' }
  const req = new NextRequest('https://editor.example'+url,{headers})
  const route = {params:{action:'me'}}
  expect((await GET(req,route)).status).toBe(200)
  expect((await POST(new NextRequest(req.url,{method:'POST',headers}),route)).status).toBe(403)
  expect((await GET(req,{params:{action:'jobs'}})).status).toBe(403)
  expect((await GET(new NextRequest(req.url,{headers:{...headers,origin:'https://other.example'}}),route)).status).toBe(403)
  expect(upstream).toHaveBeenCalledOnce()
  expect(upstream.mock.calls[0][0]).toBe('https://api.chorono.com/api/v1/desktop-hub/me')
  expect(Object.fromEntries(new Headers(upstream.mock.calls[0][1].headers))).toEqual({authorization:'Bearer example'})
})
