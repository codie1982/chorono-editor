import type { HomeFeed } from '@/lib/editor/home/feed'
import { BoundedBinaryReader } from '@/lib/resources/io'
import { mergeReleases, officialWebsite, parseBlogArticles, parsePublishedRelease, parseReleaseHistory, parseReleaseNews } from './homeSources'

const updateApi = 'https://api.chorono.com/api/v1/editor/updates'
const releaseApi = 'https://api.github.com/repos/codie1982/chorono-editor/releases?per_page=8'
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
  const results = await Promise.allSettled([
    activeRelease('stable', target),
    activeRelease('beta', target),
    readText(releaseApi).then(text => parseReleaseHistory(JSON.parse(text))),
    readText(`${officialWebsite}/sitemap-docs-resources.xml`).then(parseReleaseNews),
    readText(`${officialWebsite}/blog`).then(parseBlogArticles),
  ] as const)
  const [stable, beta, history, news, blog] = results
  const active = [stable, beta].flatMap(result => result.status === 'fulfilled' && result.value ? [result.value] : [])
  return {
    releases: history.status === 'fulfilled' || active.length || (stable.status === 'fulfilled' && beta.status === 'fulfilled')
      ? mergeReleases(history.status === 'fulfilled' ? history.value : [], active) : null,
    news: news.status === 'fulfilled' ? news.value : null,
    blog: blog.status === 'fulfilled' ? blog.value : null,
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
