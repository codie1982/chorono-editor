/** Copy only a verified, explicit desktop decision. This never grants sharing
 * and never transmits a localStorage identity, diagnostic or analytics event. */
export function recordPreference(slug: 'editor-analytics' | 'editor-diagnostics', choice: 'allowed' | 'denied' | 'dismissed') {
  if (typeof window === 'undefined') return
  const host = window as Window & {
    choronoDesktopEnvironment?: string
    choronoHub?: { recordPreference?: (slug: string, choice: string) => Promise<boolean> }
  }
  if (host.choronoDesktopEnvironment === 'production') {
    void host.choronoHub?.recordPreference?.(slug, choice).catch(() => {})
  }
}
