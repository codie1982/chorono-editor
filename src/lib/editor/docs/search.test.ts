import { afterEach, expect, it, vi } from 'vitest'
import { GET } from '@/app/api/editor/docs/search/route'
import { documentationUrl } from '@/components/help/documentation'
import { readPublishedGuides } from './search'

const row = { href: '/docs/releases/0.6.0#3d-render-and-export', title: 'Release notes', section: 'Render',
  group: 'Resources', text: 'Render a scene' }
const packet = (results: unknown[]) => ({ data: { results, source: 'elasticsearch' } })
const request = (query: string) => new Request('http://localhost/api/editor/docs/search?' + query, {
  headers: { 'x-chorono-desktop-session': 'fixture', cookie: 'private' },
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

it('preserves heading destinations, rank, Unicode and the root, with normal Help attribution', () => {
  const guides = readPublishedGuides(packet([row, row, { ...row, href: '/docs' }, { ...row, href: '/docs/tools#çizim' }]))
  expect(guides.map(item => item.href)).toEqual([row.href, '/docs', '/docs/tools#çizim'])
  const url = new URL(documentationUrl(guides[0].href))
  expect(url.origin).toBe('https://www.chorono.com')
  expect(url.pathname + url.hash).toBe(row.href)
  expect(url.searchParams.get('utm_source')).toBe('chorono_editor')
  expect(url.searchParams.get('utm_campaign')).toBe('editor_help')
})

it('never opens an origin or arbitrary URI from search data', () => {
  const unsafe = ['//evil.test', '/docs/../x', '/docs/%2f', 'javascript:bad()', '/docs?redirect=x', '/docs\\evil', '/docs-test']
  for (const href of unsafe) expect(() => readPublishedGuides(packet([{ ...row, href }]))).toThrow()
  expect(readPublishedGuides(packet([{ ...row, href: '/docs#' }, row]))).toEqual([row])
  expect(() => readPublishedGuides({ data: { results: [row] } })).toThrow()
})

it('bounds and sanitizes the public lookup, forwarding neither session nor extra fields', async () => {
  const fetcher = vi.fn(async (_url: URL, _options: RequestInit) => Response.json(packet([{ ...row, internal: 'hidden' }])))
  vi.stubGlobal('fetch', fetcher)
  vi.stubEnv('CHORONO_DEV_EDITOR_FEED_ORIGIN', undefined)
  vi.stubEnv('CHORONO_DESKTOP_SESSION', undefined)
  expect((await GET(request('q=render'))).status).toBe(404)
  vi.stubEnv('CHORONO_DESKTOP_SESSION', 'fixture')
  for (const query of ['q=a', 'q=a&q=b', 'q=' + 'x'.repeat(121)]) expect((await GET(request(query))).status).toBe(400)
  const result = await GET(request('q=3D+%26+render&limit=900&url=untrusted'))
  expect(await result.json()).toEqual({ guides: [row] })
  expect(fetcher).toHaveBeenCalledTimes(1)
  const [url, init] = fetcher.mock.calls[0]
  expect(url.href).toBe('https://api.chorono.com/api/v1/docs/search?q=3D+%26+render&limit=12')
  expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' })
  expect(init.headers).not.toHaveProperty('cookie')
  expect(init.headers).not.toHaveProperty('x-chorono-desktop-session')
})

it('returns an unavailable state on transport failure, excessive data and invalid payloads', async () => {
  vi.stubEnv('CHORONO_DESKTOP_SESSION', 'fixture')
  for (const response of [new Response(null, { status: 503 }), new Response('bad'),
    Response.json(packet([{ ...row, text: 'x'.repeat(140000) }]))]) {
    vi.stubGlobal('fetch', async () => response)
    expect((await GET(request('q=timeline'))).status).toBe(503)
  }
})
