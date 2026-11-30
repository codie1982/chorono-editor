import { EditorAnalytics } from '../EditorAnalytics'
import { analyticsEligible, type AnalyticsEnvironment } from '../policy'

export const calls: { name: string; parameters: Readonly<Record<string, string | number>> }[] = []
export let loads = 0
export let update = () => {}
export const environment: AnalyticsEnvironment = { production: false, enabled: true, automated: false,
  desktop: true, desktopEnvironment: 'test', hostname: '127.0.0.1', protocol: 'http:' }
const preferences = new Map<string, string>()

/** Acceptance-only transport: impossible to load a script or contact Google. */
export const editorAnalytics = new EditorAnalytics({ getItem: key => preferences.get(key) ?? null,
  setItem: (key, value) => { preferences.set(key, value) } }, {
  start(ready) { loads++; queueMicrotask(ready) }, stop() {},
  send(name, parameters) { calls.push({ name, parameters }); update() },
}, () => analyticsEligible(environment), () => performance.now())

/** Bind visible fixture log updates without mutating the production collector. */
export function observe(listener: () => void): () => void {
  update = listener
  return () => { update = () => {} }
}

/** Deliberate fixture control; it never changes the real profile's preference. */
export function resetConsent(): void { preferences.clear(); editorAnalytics.synchronize() }

export type { AnalyticsChoice, AnalyticsSnapshot, OutputFormat, OutputOutcome } from '../EditorAnalytics'
