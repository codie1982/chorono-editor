// Firebase's Chorono Editor Desktop web stream, in GA4 property 567715380.
export const EDITOR_MEASUREMENT_ID = 'G-QRZXFTZG10'
export const ANALYTICS_DISABLE_FLAG = `ga-disable-${EDITOR_MEASUREMENT_ID}` as const
export const ANALYTICS_CONSENT_KEY = `chorono.editor.analytics.v1.${EDITOR_MEASUREMENT_ID}`

export interface AnalyticsEnvironment {
  production: boolean
  enabled: boolean
  automated: boolean
  desktop: boolean
  desktopEnvironment?: string
  hostname: string
  protocol: string
}

/** Production builds alone are insufficient: next start on loopback stays off.
 * A packaged Electron main process explicitly admits installed users on loopback;
 * smoke/test launches and unknown desktop environments always fail closed.
 * Public HTTPS editor deployments can opt in at build time. No IO or mutation. */
export function analyticsEligible(environment: AnalyticsEnvironment): boolean {
  if (!environment.production || !environment.enabled || environment.automated) return false
  if (environment.desktop) return environment.desktopEnvironment === 'production'
  const host = environment.hostname.toLowerCase().replace(/\.$/, '')
  return environment.protocol === 'https:' && host !== '' && host !== 'localhost' &&
    !host.endsWith('.localhost') && !/^127\./.test(host) && !['::1', '[::1]', '0.0.0.0'].includes(host)
}
