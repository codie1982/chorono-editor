/** Versioned preference kept separate from the existing general analytics choice. */
export const matchingKey = 'chorono.editor.downloadMatching.v1'
type MatchingHost = Window & { choronoDesktop?: boolean; choronoHub?: {
  setLaunchSharing?: (analytics: boolean, match: boolean) => Promise<void>
} }

/** Read only an explicit opt-in. Missing, corrupt and inaccessible values fail closed. */
export function matchingAllowed(): boolean {
  try { return window.localStorage.getItem(matchingKey) === 'allowed' } catch { return false }
}

/** Only the native editor can retrieve a code. The main process checks the actual build. */
export function supportsMatching(): boolean {
  if (typeof window === 'undefined') return false
  const host = window as MatchingHost
  return host.choronoDesktop === true && typeof host.choronoHub?.setLaunchSharing === 'function' &&
    /Windows|Linux/.test(navigator.userAgent)
}

/** Relay both grants. Old general grants may only enable the account-level launch signal. */
export function setLaunchSharing(allowed: boolean, match = matchingAllowed()): void {
  const host = window as MatchingHost
  void host.choronoHub?.setLaunchSharing?.(allowed, allowed && match).catch(() => {})
}

/** Save an explicit choice. On a failed write cancel matching for this session. */
export function chooseMatching(allowed: boolean, analytics: boolean): boolean {
  try {
    window.localStorage.setItem(matchingKey, allowed ? 'allowed' : 'denied')
    if (matchingAllowed() !== allowed) throw Error('Preference not saved')
    if (analytics) setLaunchSharing(true, allowed)
    return true
  } catch {
    if (analytics) setLaunchSharing(true, false)
    return false
  }
}
