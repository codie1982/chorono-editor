export const docsQueryLimit = 120
export const docsResultLimit = 12

declare const documentationPath: unique symbol
/** Validated relative route, never a raw search-service URL. */
export type PublishedPath = string & { readonly [documentationPath]: true }

/** Plain-text excerpts and canonical destinations are the only published fields used by Helper Docs. */
export interface PublishedGuide {
  href: PublishedPath
  title: string
  section: string
  group: string
  text: string
}

const guidePath = new RegExp('^/docs(?:/[a-z0-9]+(?:[-.][a-z0-9]+)*)*(?:#[\\p{L}\\p{M}\\p{N}_-]+)?$', 'u')

/** The URL owner remains chorono.com. Reject host, credentials, queries,
 * traversal and encoded separators before constructing a link for Electron. */
export function isDocumentationPath(href: unknown): href is PublishedPath {
  return typeof href === 'string' && href.length <= 1024 && guidePath.test(href)
}

/** Keep ranking order and distinct headings, dropping duplicate destinations.
 * An invalid response is an unavailable service, not an empty search result. */
export function readPublishedGuides(payload: unknown): PublishedGuide[] {
  const data = (payload as { data?: { results?: unknown; source?: string } } | null)?.data
  if (data?.source !== 'elasticsearch' || !Array.isArray(data.results) || data.results.length > docsResultLimit)
    throw new Error('Invalid documentation response.')
  const seen = new Set<string>()
  const guides: PublishedGuide[] = []
  for (const row of data.results as Partial<PublishedGuide>[]) {
    if (!isDocumentationPath(row?.href) || seen.has(row.href) || typeof row.title !== 'string' || !row.title.trim()
        || typeof row.section !== 'string' || typeof row.group !== 'string' || typeof row.text !== 'string') continue
    seen.add(row.href)
    guides.push({ href: row.href, title: row.title.trim().slice(0, 180), section: row.section.trim().slice(0, 240),
      group: row.group.trim().slice(0, 100), text: row.text.trim().slice(0, 1800) })
  }
  if (data.results.length && !guides.length) throw new Error('Invalid documentation results.')
  return guides
}
