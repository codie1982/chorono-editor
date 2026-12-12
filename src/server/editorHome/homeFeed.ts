import type { HomeFeed } from '@/lib/editor/home/feed'
import { BoundedBinaryReader } from '@/lib/resources/io'
import { mergeReleases, officialWebsite, parsePublishedRelease } from './homeSources'

const apiOrigin = (process.env.CHORONO_DEV_EDITOR_FEED_ORIGIN || 'https://api.chorono.com').replace(/\/$/, '')
const updateApi = apiOrigin + '/api/v1/editor/updates'
const homeApi = apiOrigin + '/api/v1/editor/home'

/** Older Server builds expose the published blog separately. */
async function editorialFeed() {
  try { return JSON.parse(await readText(homeApi)).data }
  catch {
    const { data } = JSON.parse(await readText(apiOrigin + '/api/v1/blog'))
    const posts: { title: string; slug: string; category?: string }[] = Array.isArray(data?.posts) ? data.posts : []
    const copy = (items: typeof posts) => items.slice(0, 8).map(post => ({ title: post.title, url: officialWebsite + '/blog/' + post.slug }))
    return { blog: copy(posts), news: copy(posts), guides: copy(posts.filter(post => /guide|tutorial|workflow|recipes/i.test(post.category ?? ''))) }
  }
}
const maxAge = 15 * 60 * 1000
const refreshDelay = 30 * 1000
let cached: { feed: HomeFeed; loadedAt: number } | undefined
let loading: Promise<HomeFeed> | undefined

/** Reuse existing published sources. One bounded request set per process is
 * shared by Home opens, and manual checks can refresh after a short cooldown. */
export async function getHomeFeed(refresh: boolean): Promise<HomeFeed> {
  const now = Date.now()
  if (cached && now - cached.loadedAt < (refresh ? refreshDelay : maxAge)) return cached.feed
  if (!loading) {
    loading = readHomeSources().then(feed => { cached = { feed, loadedAt: Date.now() }; return feed })
      .finally(() => { loading = undefined })
  }
  return await loading
}

/** Build independent section results so one unavailable source cannot hide
 * content from the other public sources. Platform updates use CMS only. */
async function readHomeSources(): Promise<HomeFeed> {
  const target = nativeTarget()
  const [stable, beta, content] = await Promise.allSettled([
    activeRelease('stable', target), activeRelease('beta', target),
    editorialFeed(),
  ] as const)
  const active = [stable, beta].flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : [])
  const editorial = content.status === 'fulfilled' ? content.value : undefined
  const articles = (items: unknown) => Array.isArray(items) ? items.slice(0, 8).flatMap(item => {
    if (typeof item?.title !== 'string' || typeof item?.url !== 'string' ||
        !item.url.startsWith(officialWebsite + '/blog/') || !/^https:\/\/www\.chorono\.com\/blog\/[a-z0-9-]+$/.test(item.url)) return []
    return [{ title: item.title.slice(0, 240), url: item.url }]
  }) : null
  const history = Array.isArray(editorial?.releases) ? editorial.releases.slice(0, 8).filter((item: {
    version?: string; preview?: boolean; url?: string;
  }) => typeof item?.version === 'string' && /^\d+\.\d+\.\d+(?:-[\w.]+)?$/.test(item.version) &&
    typeof item.preview === 'boolean').map((item: { version: string; preview: boolean; url?: string }) => ({
      version: item.version, preview: item.preview, url: articles([{ title: item.version, url: item.url }])?.[0]?.url,
    })) : []
  return {
    releases: editorial?.releases || active.length ? mergeReleases(history, active) : null,
    news: articles(editorial?.news), guides: articles(editorial?.guides), blog: articles(editorial?.blog),
    stable: stable.status === 'fulfilled' ? { status: 'ready', version: stable.value?.version ?? null }
      : { status: 'unavailable', version: null },
  }
}

/** Read the CMS feed for this binary. HTTP 204 is a valid unpublished feed. */
async function activeRelease(channel: 'stable' | 'beta', target: string | undefined) {
  if (!target) throw new Error('No release feed for this platform')
  const signal = AbortSignal.timeout(5000)
  const response = await fetch(`${updateApi}/${channel}/${target}`, { signal, cache: 'no-store', redirect: 'error' })
  if (response.status === 204) return null
  return parsePublishedRelease(JSON.parse(await responseText(response, signal)), channel, target)
}

/** Resolve targets using the same names registered by Chorono Server. */
function nativeTarget(): string | undefined {
  if (process.platform === 'darwin' && ['arm64', 'x64'].includes(process.arch)) return `mac-${process.arch}`
  if (process.platform === 'win32' && process.arch === 'x64') return 'windows-x64'
  if (process.platform === 'linux' && process.arch === 'x64') return 'linux-x64'
}

/** Fetch only fixed official URLs without cookies or origin-provided redirects. */
async function readText(url: string): Promise<string> {
  const signal = AbortSignal.timeout(5000)
  const response = await fetch(url, { signal, cache: 'no-store', redirect: 'error', headers: { 'User-Agent': 'Chorono Editor' } })
  return await responseText(response, signal)
}

/** Bound decompressed response bytes and release the borrowed buffer. */
async function responseText(response: Response, signal: AbortSignal): Promise<string> {
  const input = await new BoundedBinaryReader({ maxBytes: 512 * 1024 }).readResponse(response, { signal })
  try { return new TextDecoder().decode(input.buffer) }
  finally { input.release() }
}
