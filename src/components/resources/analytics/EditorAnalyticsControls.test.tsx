import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { EditorAnalyticsConsentContent, EditorAnalyticsSettingsView } from './EditorAnalyticsControls'
import type { AnalyticsSnapshot } from '@/lib/editor/analytics'

const ready: AnalyticsSnapshot = { ready: true, eligible: true, storageAvailable: true, choice: 'unknown', status: 'off' }

describe('editor analytics preference UI', () => {
  it('discloses Google, cookies, IP and usage-only scope with no preselected permission', () => {
    const choose = vi.fn(), html = renderToStaticMarkup(<EditorAnalyticsConsentContent onChoose={choose} />)
    for (const label of ['Google Analytics', 'network IP', 'cookies', 'Project content', 'file paths', 'separate from error sharing',
      'Resources → Interaction', 'Close usage analytics question', 'Allow usage analytics']) expect(html).toContain(label)
    expect(html).not.toContain('checked='); expect(choose).not.toHaveBeenCalled()
  })
  it('keeps unknown/denied/dismissed unchecked and disables ineligible or unpersistable sessions', () => {
    for (const choice of ['unknown', 'denied', 'dismissed'] as const) {
      const html = renderToStaticMarkup(<EditorAnalyticsSettingsView snapshot={{ ...ready, choice }} onChoose={() => {}} />)
      expect(html).not.toContain('checked=')
    }
    for (const override of [{ eligible: false }, { storageAvailable: false }, { ready: false }]) {
      const html = renderToStaticMarkup(<EditorAnalyticsSettingsView snapshot={{ ...ready, ...override }} onChoose={() => {}} />)
      expect(html).toMatch(/<input[^>]*disabled=""/)
    }
    const allowed = renderToStaticMarkup(<EditorAnalyticsSettingsView snapshot={{ ...ready, choice: 'allowed' }} onChoose={() => {}} />)
    expect(allowed).toContain('checked=""'); expect(allowed).toContain('turn it off at any time')
  })
})
