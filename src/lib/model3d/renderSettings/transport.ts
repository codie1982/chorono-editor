import type { ModelRenderSettings } from './modelRenderSettings'

/** A frozen local CPU job. Re-resolve stable material IDs for every pose.
 * Zero denoise skips OIDN. The HDR file remains a project environment asset. */
export type TransportSettings = {
  version: 2
  maxBounces: number
  environmentSamples: number
  lightSamples: number
  denoise: number
  /** Ordered OIDN frames reuse compatible surfaces within each shot. */
  temporal?: boolean
  guides: 'none' | 'preview' | 'prefilter'
  sobol: boolean
  adaptive?: boolean
  /** Optional production floor for primary hits with perceptual roughness ≤ 0.2. */
  glossyMinSamples?: number
  contact?: { instanceId: string; nodeId: string; slotId: string; strength: number }
}

export const defaultTransport: Readonly<TransportSettings> = {
  version: 2, maxBounces: 2, environmentSamples: 2, lightSamples: 1,
  denoise: 0, guides: 'prefilter', sobol: false,
}

export type TransportCapabilities = { version: 2; oidn: boolean; temporal?: boolean; glossyMinSamples?: number }

/** Return the same actionable rejection for the production panel and scripted
 * requests. An older CPU runtime can still render profiles without a floor. */
export function transportSupportError(t?: TransportSettings, caps?: TransportCapabilities | null): string {
  if (!t) return ''
  if (!caps) return 'Local renderer lacks Transport v2. Update the runtime or turn off HDRI + Specular GI.'
  if (t.glossyMinSamples !== undefined && t.glossyMinSamples > (caps.glossyMinSamples ?? 0))
    return 'The local renderer cannot apply this glossy sample minimum. Update the runtime or turn off the minimum.'
  if (t.denoise > 0 && !caps.oidn) return 'Full-frame denoise requires an OIDN build. Turn it off or update the runtime.'
  if (t.temporal && (!caps.temporal || !(t.denoise > 0)))
    return 'Temporal denoise requires full-frame denoise and an updated CPU runtime.'
  return ''
}

/** Reject incompatible profiles and malformed persisted controls before
 * capturing any geometry. A missing transport field preserves v1 jobs. */
export function assertTransport(settings: ModelRenderSettings) {
  const t = settings.transport
  const count = (n: number) => Number.isInteger(n) && n >= 1 && n <= 64
  const unit = (n: number) => Number.isFinite(n) && n >= 0 && n <= 1
  if (settings.device !== 'cpu' || settings.shader !== 'pbr' || settings.gi || settings.toonGI?.enabled ||
      settings.history || settings.toonFinish)
    throw Error('Transport v2 requires exclusive local CPU PBR lighting.')
  if (!t || Object.keys(t).some(key => key !== 'contact' && key !== 'temporal' && key !== 'adaptive' && key !== 'glossyMinSamples' && !Object.hasOwn(defaultTransport, key)) ||
      t.version !== 2 || !Number.isInteger(t.maxBounces) || t.maxBounces < 0 || t.maxBounces > 4 ||
      !count(t.environmentSamples) || !count(t.lightSamples) || !unit(t.denoise) ||
      !['none','preview','prefilter'].includes(t.guides) || typeof t.sobol !== 'boolean' || ('adaptive' in t && typeof t.adaptive !== 'boolean'))
    throw Error('Invalid CPU PBR transport settings.')
  if ('temporal' in t && (typeof t.temporal !== 'boolean' || (t.temporal && !t.denoise)))
    throw Error('Temporal denoise requires positive full-frame denoise strength.')
  if ('glossyMinSamples' in t) {
    const n = t.glossyMinSamples
    if (!t.adaptive || typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 4096)
      throw Error('Glossy minimum requires adaptive sampling and an integer from 1 to 4096.')
  }
  if ('contact' in t) {
    const c = t.contact
    if (!c || Object.keys(c).length !== 4 || !unit(c.strength) ||
        ![c.instanceId,c.nodeId,c.slotId].every(id => typeof id === 'string' && id.length && id.length <= 512))
      throw Error('Choose an imported material slot and a contact strength from 0 to 1.')
  }
}
