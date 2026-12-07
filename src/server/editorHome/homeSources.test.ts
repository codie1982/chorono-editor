import { describe, expect, it } from 'vitest'
import { mergeReleases, parseBlogArticles, parsePublishedRelease, parseReleaseHistory, parseReleaseNews } from './homeSources'

describe('desktop Home sources', () => {
  it('combines current CMS metadata and genuine public tags without exposing an installer', () => {
    const envelope = { payload: JSON.stringify({ schema: 1, product: 'chorono-editor', channel: 'stable',
      target: 'mac-arm64', version: '0.6.0', notes: 'Published notes', artifact: { url: 'https://cdn.example/install.zip' } }), signature: 'encoded-signature' }
    const cms = parsePublishedRelease(envelope, 'stable', 'mac-arm64')
    expect(cms).toEqual({ version: '0.6.0', preview: false, notes: 'Published notes' })
    expect(() => parsePublishedRelease(envelope, 'stable', 'linux-x64')).toThrow()
    const history = parseReleaseHistory([
      { tag_name: 'v0.5.0', draft: false, prerelease: false, html_url: 'https://github.com/codie1982/chorono-editor/releases/tag/v0.5.0' },
      { tag_name: 'v9.0.0', draft: true, prerelease: false, html_url: 'https://github.com/codie1982/chorono-editor/releases/tag/v9.0.0' },
      { tag_name: 'v1.0.0', draft: false, prerelease: false, html_url: 'https://other.example/install' },
    ])
    expect(mergeReleases(history, [cms]).map(row => row.version)).toEqual(['0.6.0', '0.5.0'])
  })

  it('reads published article links only from Chorono’s structured metadata', () => {
    const official = 'https://www.chorono.com'
    const xml = `<urlset><url><loc>${official}/docs/releases/0.4.0</loc></url><url><loc>${official}/docs/troubleshooting</loc></url></urlset>`
    expect(parseReleaseNews(xml)).toEqual([{ title: 'Chorono Editor v0.4.0 release notes', url: `${official}/docs/releases/0.4.0` }])
    const graph = { '@graph': [{ '@type': 'ItemList', itemListElement: [
      { name: 'Animating with Chorono', url: `${official}/blog/animating-with-chorono` },
      { name: 'Unknown', url: 'https://www.chorono.com.example/blog/unknown' },
    ] }] }
    expect(parseBlogArticles(`<script type="application/ld+json">${JSON.stringify(graph)}</script>`))
      .toEqual([{ title: 'Animating with Chorono', url: `${official}/blog/animating-with-chorono` }])
  })
})
