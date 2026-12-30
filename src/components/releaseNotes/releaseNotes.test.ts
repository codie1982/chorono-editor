import { describe, expect, it, vi } from 'vitest'
import editor from '../../../package.json'
import desktop from '../../../packages/desktop/package.json'
import { claimReleaseNotesDisplay, featuredReleaseNotes, RELEASE_NOTES_SEEN_KEY } from './releaseNotes'

describe('release notes first display', () => {
  it('claims a release once, then permits a different release once', () => {
    const values = new Map<string, string>()
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
    expect(claimReleaseNotesDisplay(storage, '0.4.0', '0.4.0')).toBe(true)
    expect(values.get(RELEASE_NOTES_SEEN_KEY)).toBe('0.4.0')
    expect(claimReleaseNotesDisplay(storage, '0.4.0', '0.4.0')).toBe(false)
    expect(claimReleaseNotesDisplay(storage, '0.4.1', '0.4.0')).toBe(false)
    expect(claimReleaseNotesDisplay(storage, '0.5.0', '0.5.0')).toBe(true)
  })

  it('skips automatic display if it cannot persist the one-time marker', () => {
    const storage = { getItem: () => null, setItem: () => { throw new Error('Storage blocked') } }
    expect(claimReleaseNotesDisplay(storage, '0.4.0', '0.4.0')).toBe(false)
  })
})

it('targets the same version in both editors and both release links', () => {
  const { version, url, turkishUrl } = featuredReleaseNotes
  expect(version).toBe(editor.version)
  expect(version).toBe(desktop.version)
  expect(new URL(url).pathname).toBe(`/codie1982/chorono-editor/releases/tag/v${version}`)
  expect(new URL(turkishUrl).pathname).toBe(`/codie1982/chorono-editor/blob/v${version}/docs/tr/releases/v${version}.md`)
})

it('keeps the browser announcement available for release after a preview', () => {
  const { version } = featuredReleaseNotes
  let marker = '0.6.3'
  const store = { getItem: () => marker, setItem: (_: string, value: string) => { marker = value } }
  expect(claimReleaseNotesDisplay(store, version, version, false)).toBe(false)
  expect(marker).toBe('0.6.3')
  expect(claimReleaseNotesDisplay(store, version, version, true)).toBe(true)
  expect(claimReleaseNotesDisplay(store, version, version, true)).toBe(false)
})

it('only enables release links for the matching stable build input', async () => {
  try {
    for (const version of [undefined, editor.version + '-beta.1', editor.version]) {
      vi.stubEnv('NEXT_PUBLIC_CHORONO_RELEASE_NOTES_VERSION', version)
      vi.resetModules()
      const { featuredReleaseNotes } = await import('./releaseNotes')
      expect(featuredReleaseNotes.published).toBe(version === editor.version)
    }
  } finally {
    vi.unstubAllEnvs()
    vi.resetModules()
  }
})
