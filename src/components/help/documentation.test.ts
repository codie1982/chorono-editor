import { describe, expect, it } from 'vitest'
import { documentationPages, documentationUrl, propertyHelpTopics, type DocumentationTopic } from './documentation'
import { featuredReleaseNotes } from '@/components/releaseNotes/releaseNotes'

describe('documentationUrl', () => {
  it('adds one editor source to every catalog topic and both featured release links', () => {
    const topics = Object.keys(documentationPages) as DocumentationTopic[]
    for (const href of [...topics.map(documentationUrl), featuredReleaseNotes.url, featuredReleaseNotes.turkishUrl]) {
      expect(new URL(href).searchParams.getAll('utm_source')).toEqual(['chorono_editor'])
    }
  })

  it('preserves the destination, query and fragment of an external documentation URL', () => {
    const original = new URL('https://example.test/releases?lang=en&utm_source=old#changes')
    const url = new URL(documentationUrl(original))

    expect(url.href).toBe('https://example.test/releases?lang=en&utm_source=chorono_editor#changes')
    expect(original.searchParams.get('utm_source')).toBe('old')
  })

  it('opens the Link & IK guide from the Properties tab', () => {
    const url = new URL(documentationUrl(propertyHelpTopics.links))

    expect(url.pathname).toBe('/docs/editor/properties/link-ik')
    expect(url.searchParams.get('utm_campaign')).toBe('editor_help')
  })

  it('keeps a guide heading after editor attribution parameters', () => {
    const url = new URL(documentationUrl('editor/canvas/snapping#add-and-edit-ruler-guides'))

    expect(url.origin).toBe('https://www.chorono.com')
    expect(url.pathname).toBe('/docs/editor/canvas/snapping')
    expect(url.hash).toBe('#add-and-edit-ruler-guides')
    expect(url.searchParams.get('utm_source')).toBe('chorono_editor')
    expect(url.searchParams.get('utm_medium')).toBe('referral')
    expect(url.searchParams.get('utm_campaign')).toBe('editor_help')
  })
})
