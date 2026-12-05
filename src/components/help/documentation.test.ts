import { readFileSync } from 'node:fs'
import { release060PlanHelp } from './release060PlanHelp'
import { describe, expect, it } from 'vitest'
import { documentationPages, documentationUrl, propertyHelpTopics, type DocumentationTopic } from './documentation'
import { modelWorkspaces } from '@/components/detail/model3d/modelWorkspaces'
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

  it('opens the 3D Simulation handbook from the Simulation workspace', () => {
    const workspace = modelWorkspaces.find(item => item.id === 'simulation')!
    const url = new URL(documentationUrl(workspace.helpTopic))

    expect(url.pathname).toBe('/docs/editor/3d/simulation')
    expect(url.hash).toBe('')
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

describe('v0.6.0 2D plan help', () => {
  it('covers each accepted plan item once with an offline start and handbook section', () => {
    const acceptance = JSON.parse(readFileSync(new URL('../../../docs/acceptance/editor-v060-2d-plan-progress.json', import.meta.url), 'utf8'))
    expect(release060PlanHelp.map(item => item.id)).toEqual(Object.keys(acceptance.items))
    expect(release060PlanHelp).toHaveLength(41)
    for (const item of release060PlanHelp) {
      expect(item.quickStart.trim().length).toBeGreaterThan(30)
      const url = new URL(documentationUrl(item.guide))
      expect(url.origin).toBe('https://www.chorono.com')
      expect(url.pathname).toMatch(/^\/docs\/editor\//)
      expect(url.hash).not.toBe('')
      expect(url.searchParams.get('utm_campaign')).toBe('editor_help')
    }
  })
})
