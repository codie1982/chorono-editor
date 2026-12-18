import { afterEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET, POST, PUT } from '@/app/api/server-render/[...path]/route'
import { browserTransport, desktopTransport, RenderClient } from './client'
import { events } from './events'

const base = 'https://editor.example/api/server-render/'
const id = 'a70a67c7-8872-412d-9532-c66996dab7a7'
const headers = { 'X-Chorono-Editor':'render', Authorization:'Bearer example', host:'editor.example' }

afterEach(() => vi.unstubAllGlobals())

it('protects the browser relay and drops cookies and identity headers',async () => {
  const upstream = vi.fn(async (_url:string,_options:RequestInit) => Response.json([]))
  vi.stubGlobal('fetch',upstream)
  const route = {params:{path:['jobs']}}
  const input = (extra: Record<string,string>) => new NextRequest(base+'jobs',{headers:{...headers,...extra}})
  expect((await GET(input({origin:'https://other.example'}),route)).status).toBe(403)
  expect((await GET(input({Authorization:''}),route)).status).toBe(401)
  expect((await GET(input({}),{params:{path:['admin','usage']}})).status).toBe(403)
  expect(upstream).not.toHaveBeenCalled()
  await GET(input({cookie:'session=secret','x-chorono-owner':'another',origin:'https://editor.example'}),route)
  const [url,options]=upstream.mock.calls[0]
  expect(url).toBe('https://api.chorono.com/api/v1/render/jobs')
  expect(options.redirect).toBe('error')
  expect(Object.fromEntries(new Headers(options.headers))).toEqual({authorization:'Bearer example'})
})

it('submits and cancels when Node supplies an empty request stream',async () => {
  const upstream = vi.fn(async (_url:string,_options:RequestInit) => Response.json({}))
  vi.stubGlobal('fetch',upstream)
  for (const command of ['submit','cancel']) {
    const path=['jobs',id,command]
    const req = new NextRequest(base+path.join('/'),{method:'POST',headers:{...headers,'content-length':'0'},body:new Uint8Array()})
    expect((await POST(req,{params:{path}})).ok).toBe(true)
    expect(upstream.mock.calls.at(-1)?.[1].body).toBeNull()
  }
})

it('streams the exact GLB bytes and includes the required upload length',async () => {
  const path = ['jobs',id,'inputs','0']
  const data = new Uint8Array(42).fill(9)
  vi.stubGlobal('fetch',vi.fn(async (url:string,options:RequestInit) => {
    expect(url).toBe('https://api.chorono.com/api/v1/render/'+path.join('/'))
    expect(new Headers(options.headers).get('content-length')).toBe('42')
    expect(new Uint8Array(await new Response(options.body).arrayBuffer())).toEqual(data)
    return Response.json({})
  }))
  const req = new NextRequest(base+path.join('/'),{method:'PUT',headers:{...headers,'content-length':'42'},body:data})
  expect((await PUT(req,{params:{path}})).ok).toBe(true)
})

it('refreshes expired browser access once, keeping credentials out of the URL',async () => {
  const upstream=vi.fn().mockResolvedValueOnce(new Response(null,{status:401})).mockResolvedValueOnce(Response.json([]))
  vi.stubGlobal('fetch',upstream)
  const client = new RenderClient(browserTransport(async force => force ? 'renewed' : 'original'))
  expect(await client.jobs(new AbortController().signal)).toEqual([])
  expect(upstream.mock.calls[1][0]).toBe('/api/server-render/jobs')
  expect(upstream.mock.calls[1][1].headers.Authorization).toBe('Bearer renewed')
})

it('closes native SSE on early consumer exit and passes the cursor to the main process',async () => {
  const renderAbort=vi.fn().mockResolvedValue(undefined)
  const renderRequest=vi.fn().mockResolvedValue({status:200,stream:true})
  const bridge={renderAbort,renderRequest,renderReveal:vi.fn(),renderRead:vi.fn().mockResolvedValue(
    new TextEncoder().encode('event: render.ready\ndata: {}\n\n'))}
  const response=await desktopTransport(bridge,'me')('/events',{cursor:id},new AbortController().signal)
  for await (const change of events(response)) { expect(change.event).toBe('render.ready'); break }
  expect(renderRequest).toHaveBeenCalledWith('me',expect.objectContaining({path:'/events',cursor:id}))
  expect(renderAbort).toHaveBeenCalledWith(renderRequest.mock.calls[0][1].id)
})
