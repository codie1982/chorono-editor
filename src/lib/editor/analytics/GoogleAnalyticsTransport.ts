import type { AnalyticsTransport } from './EditorAnalytics'
import { ANALYTICS_DISABLE_FLAG, EDITOR_MEASUREMENT_ID } from './policy'

type AnalyticsWindow = Window & {
  choronoEditorDataLayer?: unknown[]
  [ANALYTICS_DISABLE_FLAG]?: boolean
}

/** Browser-only Google tag adapter. Owns one script and a dedicated data layer.
 * Start is called only after opt-in. Stop drops pending commands, disables the
 * loaded tag and clears its origin-scoped cookies; loading callbacks are detached.
 * No API secret, user ID, source URL/title/referrer or project data is provided.
 * The installed app talks directly to Google, preserving GA's IP traffic rules.
 */
export class GoogleAnalyticsTransport implements AnalyticsTransport {
  private script?: HTMLScriptElement
  private loaded = false
  private initialized = false

  constructor(private readonly host: AnalyticsWindow, private readonly document: Document,
    private readonly appVersion: string, private readonly platform: 'desktop' | 'web') {}

  /** Apply the persisted analytics grant before loading. Advertising consent and automatic page views stay off. */
  start(ready: () => void, failed: () => void): void {
    this.host[ANALYTICS_DISABLE_FLAG] = false
    this.host.choronoEditorDataLayer ??= []
    this.command('consent', 'default', {
      analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
    })
    this.command('js', new Date())
    this.command('config', EDITOR_MEASUREMENT_ID, {
      send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
      cookie_prefix: 'chorono_editor', cookie_domain: 'none',
      page_location: 'https://www.chorono.com/editor', page_title: 'Chorono Editor', page_referrer: '',
      app_name: 'Chorono Editor', app_version: this.appVersion, editor_version: this.appVersion, editor_platform: this.platform,
    })
    // Re-enable an already evaluated tag without installing duplicate listeners.
    if (this.initialized) { this.loaded = true; ready(); return }
    const script = this.document.createElement('script')
    this.script = script
    script.async = true
    script.src = `https://www.googletagmanager.com/gtag/js?id=${EDITOR_MEASUREMENT_ID}&l=choronoEditorDataLayer`
    script.referrerPolicy = 'no-referrer'
    script.onload = () => { if (this.script === script) { this.initialized = true; this.loaded = true; ready() } }
    script.onerror = () => { if (this.script === script) { this.stop(); failed() } }
    this.document.head.appendChild(script)
  }

  /** Every explicit event routes only to the separate Editor property. */
  send(name: string, parameters: Readonly<Record<string, string | number>>): void {
    if (!this.loaded || this.host[ANALYTICS_DISABLE_FLAG]) return
    this.command('event', name, { ...parameters, send_to: EDITOR_MEASUREMENT_ID })
  }

  /** Idempotent stop. Only actual revocation clears cookies; ordinary unmount and
   * reload preserve returning-user recognition while consent remains allowed.
   * It does not try to retract events already delivered. */
  stop(clearCookies = false): void {
    this.host[ANALYTICS_DISABLE_FLAG] = true
    this.loaded = false
    if (this.script) { this.script.onload = null; this.script.onerror = null; this.script.remove(); this.script = undefined }
    if (this.host.choronoEditorDataLayer) this.host.choronoEditorDataLayer.length = 0
    if (!clearCookies) return
    try {
      for (const cookie of this.document.cookie.split(';')) {
        const name = cookie.split('=')[0].trim()
        if (/^chorono_editor_ga(?:_|$)/.test(name)) this.document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax`
      }
    } catch { /* Cookie restrictions cannot prevent disabling the loaded tag. */ }
  }

  /** Google tag expects arguments records, not arrays, in its data layer. */
  private command(..._args: unknown[]): void {
    this.host.choronoEditorDataLayer?.push(arguments)
  }
}
