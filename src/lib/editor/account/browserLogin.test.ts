import { createHash } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { createWebAccount } from './webAccount'
import { RenderClient, browserTransport } from '@/lib/model3d/render/server/client'

afterEach(() => vi.unstubAllGlobals())

it('accepts only the opening window, loopback origin and expected state, then shares a refresh across panels',async () => {
  const origin = 'http://127.0.0.1:39550'
  vi.stubGlobal('location',new URL(origin))
  let start!: { state:string; challenge:string; port:number }
  let receive!: (event:unknown) => void
  const popup = {
    close:vi.fn(), closed:false, location:{
      set href(value:string) {
        expect(value).toBe('https://www.chorono.com/login?desktop=attempt')
        const valid = {source:popup,origin,data:{state:start.state,code:'valid'}}
        receive({...valid,origin:'https://other.example',data:{...valid.data,code:'bad'}})
        receive({...valid,source:{},data:{...valid.data,code:'bad'}})
        receive({...valid,data:{state:'unexpected',code:'bad'}})
        receive(valid)
      },
    },
  }
  const open = vi.fn(()=>popup)
  vi.stubGlobal('window',{open,isSecureContext:true,addEventListener:(_type:string,cb:typeof receive) => {receive=cb},removeEventListener:vi.fn()})
  let renewals = 0, revoked = false
  vi.stubGlobal('fetch', async (path:string,init:RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : null
    const headers = new Headers(init.headers)
    if (path === '/api/server-render/jobs') {
      expect(headers.get('x-chorono-editor')).toBe('render')
      return headers.get('authorization') === 'Bearer renewed' ? Response.json([]) : new Response(null,{status:401})
    }
    expect(headers.get('x-chorono-editor')).toBe('account')
    switch (path) {
      case '/api/editor/account/start':
        start = body
        expect(start.port).toBe(39550)
        return Response.json({data:{attempt:'attempt'}})
      case '/api/editor/account/exchange':
        expect(body.code).toBe('valid')
        expect(createHash('sha256').update(body.verifier).digest('base64url')).toBe(start.challenge)
        return Response.json({access_token:'first',refresh_token:'refresh',expires_in:900})
      case '/api/editor/account/me':
        expect(headers.get('authorization')).toBe('Bearer first')
        return Response.json({data:{id:'owner',displayName:'Editor',email:''}})
      case '/api/editor/account/refresh':
        expect(body.refreshToken).toBe('refresh')
        renewals++
        return Response.json({access_token:'renewed',expires_in:900})
      case '/api/editor/account/revoke':
        revoked = body.refreshToken === 'refresh'
        return new Response(null,{status:204})
      default: throw Error('Unexpected Editor endpoint')
    }
  })
  const account = createWebAccount()
  await account.signIn()
  expect(account.snapshot().error).toBeUndefined()
  const client = () => new RenderClient(browserTransport(account.snapshot().request!))
  const signal = new AbortController().signal
  await Promise.all([client().jobs(signal),client().jobs(signal)])
  expect(renewals).toBe(1)
  expect(open).toHaveBeenCalledOnce()
  expect(popup.close).toHaveBeenCalledOnce()
  await account.signOut()
  expect(revoked).toBe(true)
})
