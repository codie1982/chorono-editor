import type { HomeArticle, HomeRelease } from '@/lib/editor/home/feed'
import { compareSemanticVersions, createBuildInfo } from '@/lib/version'

export const officialWebsite = 'https://www.chorono.com'
export const officialRepository = 'https://github.com/codie1982/chorono-editor/releases'

/** Restrict remote data to exact semver strings suitable for display and comparisons. */
function releaseVersion(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 80) return
  try { return createBuildInfo(value).appVersion } catch { return undefined }
}

/** Extract bounded plain metadata from the server-validated CMS manifest.
 * Downloads and signatures are intentionally outside Home's read contract. */
export function parsePublishedRelease(input: unknown, channel: string, target: string): HomeRelease {
  const envelope = object(input)
  if (typeof envelope?.payload !== 'string' || envelope.payload.length > 12_288 || typeof envelope.signature !== 'string')
    throw new Error('Invalid release envelope')
  const manifest = object(JSON.parse(envelope.payload))
  const version = releaseVersion(manifest?.version)
  if (!version || manifest?.schema !== 1 || manifest.product !== 'chorono-editor' ||
    manifest.channel !== channel || manifest.target !== target) throw new Error('Invalid release metadata')
  return { version, preview: channel === 'beta',
    notes: typeof manifest.notes === 'string' ? manifest.notes.slice(0, 2000) : undefined }
}

/** Read only public tags belonging to the configured Chorono Editor repository. */
export function parseReleaseHistory(input: unknown): HomeRelease[] {
  if (!Array.isArray(input)) throw new Error('Invalid public release history')
  return input.slice(0, 8).flatMap(row => {
    const version = typeof row?.tag_name === 'string' && releaseVersion(row.tag_name.replace(/^v/, ''))
    const url = `${officialRepository}/tag/v${version}`
    if (!version || row.draft !== false || row.html_url !== url || typeof row.prerelease !== 'boolean') return []
    return [{ version, url, preview: row.prerelease }]
  })
}

/** Merge archived tags with current CMS entries, retaining a public notes link
 * where both sources expose the same version. Return at most eight rows. */
export function mergeReleases(history: readonly HomeRelease[], published: readonly HomeRelease[]): HomeRelease[] {
  const byVersion = new Map(history.map(release => [release.version, release]))
  published.forEach(release => byVersion.set(release.version, { ...byVersion.get(release.version), ...release }))
  return Array.from(byVersion.values()).sort((a, b) => compareSemanticVersions(b.version, a.version)).slice(0, 8)
}

/** Read published Editor release notes from the website's real docs sitemap. */
export function parseReleaseNews(xml: string): HomeArticle[] {
  if (!/<urlset[\s>]/.test(xml)) throw new Error('Invalid release notes sitemap')
  const entries = Array.from(xml.matchAll(/<loc>\s*https:\/\/www\.chorono\.com\/docs\/releases\/([a-zA-Z0-9.-]+)\s*<\/loc>/g))
    .flatMap(([, entry]) => {
      const version = releaseVersion(entry)
      return version ? [{ version, title: `Chorono Editor v${version} release notes`, url: `${officialWebsite}/docs/releases/${version}` }] : []
    })
  return entries.sort((a, b) => compareSemanticVersions(b.version, a.version)).slice(0, 8)
    .map(({ title, url }) => ({ title, url }))
}

/** Consume the official Blog page's structured ItemList without rendering or
 * executing external HTML. Only canonical on-site blog slugs become links. */
export function parseBlogArticles(html: string): HomeArticle[] {
  for (const [, payload] of Array.from(html.matchAll(/<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi))) {
    let value: Record<string, unknown> | undefined
    try { value = object(JSON.parse(payload)) } catch { continue }
    const graph = Array.isArray(value?.['@graph']) ? value['@graph'] : [value]
    const entries = graph.find(item => item?.['@type'] === 'ItemList' && Array.isArray(item.itemListElement))?.itemListElement
    if (!entries) continue
    return entries.slice(0, 8).flatMap((row: unknown) => {
      const item = object(row), title = typeof item?.name === 'string' ? item.name.trim().slice(0, 160) : ''
      const url = item?.url
      return title && typeof url === 'string' && /^https:\/\/www\.chorono\.com\/blog\/[a-z0-9-]{1,120}$/.test(url)
        ? [{ title, url }] : []
    })
  }
  throw new Error('Blog listing unavailable')
}

/** Ignore primitives and arrays at the upstream JSON boundary. */
function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}
