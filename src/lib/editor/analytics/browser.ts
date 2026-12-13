import { EditorAnalytics } from './EditorAnalytics'
import { GoogleAnalyticsTransport } from './GoogleAnalyticsTransport'
import { ANALYTICS_CONSENT_KEY, analyticsEligible } from './policy'
import { applicationBuildInfo } from '@/lib/version'

/** Evaluate actual runtime context, not just loopback or NODE_ENV. No IO. */
function eligible(): boolean {
  if (typeof window === 'undefined') return false
  const host = window as Window & { choronoDesktop?: boolean; choronoAnalyticsEnvironment?: string }
  return analyticsEligible({ production: process.env.NODE_ENV === 'production',
    enabled: process.env.NEXT_PUBLIC_CHORONO_ANALYTICS_ENABLED === '1', automated: navigator.webdriver === true,
    desktop: host.choronoDesktop === true, desktopEnvironment: host.choronoAnalyticsEnvironment,
    hostname: location.hostname, protocol: location.protocol })
}

/** Relay only the enabled state. Electron main resolves the account and build itself. */
function setLaunchSharing(allowed: boolean) {
  const host = window as Window & { choronoHub?: { setLaunchSharing?: (enabled: boolean) => Promise<void> } }
  void host.choronoHub?.setLaunchSharing?.(allowed).catch(() => {})
}

/** Lazy platform adapter: importing an editor command starts no network/storage work. */
const transport = {
  instance: undefined as GoogleAnalyticsTransport | undefined,
  start(ready: () => void, failed: () => void) {
    setLaunchSharing(true)
    this.instance ??= new GoogleAnalyticsTransport(window, document, applicationBuildInfo.appVersion,
      (window as Window & { choronoDesktop?: boolean }).choronoDesktop ? 'desktop' : 'web')
    this.instance.start(ready, failed)
  },
  send(name: string, parameters: Readonly<Record<string, string | number>>) { this.instance?.send(name, parameters) },
  stop(clearCookies = false) {
    setLaunchSharing(false)
    this.instance?.stop(clearCookies)
  },
}

export const editorAnalytics = new EditorAnalytics({
  getItem: key => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
}, transport, eligible, () => performance.now())

let owners = 0
/** Stable listener identity survives release of a different acquiring component. */
function changed(event: StorageEvent): void {
  if (event.key === null || event.key === ANALYTICS_CONSENT_KEY) editorAnalytics.synchronize()
}
/** Ref-counted editor lifetime, independent of dock mounts. Cross-tab changes and
 * storage.clear revoke immediately; each explicit event also rereads permission.
 * No polling or unload upload is introduced. Cleanup is idempotent. */
export function acquireEditorAnalytics(): () => void {
  if (owners++ === 0) { editorAnalytics.start(); window.addEventListener('storage', changed) }
  let released = false
  return () => {
    if (released) return
    released = true
    if (--owners === 0) { window.removeEventListener('storage', changed); editorAnalytics.stop() }
  }
}
