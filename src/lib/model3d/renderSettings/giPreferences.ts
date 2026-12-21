import type { ModelRenderSettings, ToonGISettings } from './modelRenderSettings'

export type DiffuseGI = {
  version: 1; enabled: true; bounces: number; intensity: number; colorBleed: number; toonCap: number; seed: number
}
export const defaultDiffuseGI: Readonly<DiffuseGI> = {
  version: 1, enabled: true, bounces: 2, intensity: 1, colorBleed: 1, toonCap: .15, seed: 42,
}
export type GIChoice = 'probe' | 'reference' | 'diffuse'
/** Scene-only memory. Never merge an inactive method into a renderer request. */
export type GIPreferences = {
  version: 1; selected: GIChoice; probe?: ToonGISettings; reference?: ToonGISettings; diffuse?: DiffuseGI
}

/** Validate complete v1 linear-light inputs. Never coerce a persisted string to a number. */
export function assertDiffuseGI(g: DiffuseGI | undefined): asserts g is DiffuseGI {
  const bounded = (v: number, max: number) => Number.isFinite(v) && v >= 0 && v <= max
  if (!g || Object.keys(g).length !== 7 || g.version !== 1 || g.enabled !== true ||
    !Number.isInteger(g.bounces) || g.bounces < 1 || g.bounces > 4 ||
    !bounded(g.intensity, 3) || !bounded(g.colorBleed, 1) || !bounded(g.toonCap, 2) ||
    !Number.isInteger(g.seed) || !bounded(g.seed, 0xffffffff)) throw Error('Invalid Diffuse GI v1 settings.')
}

/** Read older scenes without migrating them or changing their selected profile. */
export function rememberedGI(value: ModelRenderSettings): GIPreferences {
  const prefs: GIPreferences = { version: 1, selected: 'probe', ...value.giPreferences }
  if (value.gi) {
    prefs.diffuse = value.gi
    prefs.selected = 'diffuse'
  } else if (value.toonGI) {
    const key = value.toonGI.quality === 'reference' ? 'reference' : 'probe'
    prefs[key] = value.toonGI
    if (value.toonGI.enabled || !value.giPreferences) prefs.selected = key
  }
  return prefs
}

/** Return a new scene value for one explicit method change. Recalling a probe never
 * inherits Reference gain. Turning the master switch off only archives settings. */
export function chooseGI(current: ModelRenderSettings, selected: GIChoice, enabled = true): ModelRenderSettings {
  const prefs = { ...rememberedGI(current), selected }
  const result = { ...current, giPreferences: prefs }
  delete result.transport
  delete result.gi
  delete result.toonGI
  if (selected === 'diffuse') {
    if (enabled) result.gi = { ...(prefs.diffuse ?? defaultDiffuseGI) }
  } else {
    const quality = selected === 'reference' ? 'reference' : 'balanced'
    result.toonGI = { ...(prefs[selected] ?? { quality, strength: 1 }), enabled }
  }
  return result
}

/** Keep archived CPU settings when explicitly moving to GPU. Only a formerly
 * selected probe can be restored automatically, otherwise lighting stays off. */
export function changeRenderDevice(value: ModelRenderSettings): ModelRenderSettings {
  if (value.transport && (value.device !== 'cpu' || value.shader !== 'pbr')) {
    value = { ...value }
    delete value.transport
  }
  if ((value.device !== 'cpu' || value.shader !== 'toon') && value.toonFinish) {
    value = { ...value }
    delete value.toonFinish
  }
  if (value.device === 'gpu' && value.history) {
    value = { ...value }
    delete value.history
  }
  if (value.device === 'gpu' && (value.gi || value.toonGI?.quality === 'reference')) {
    const probe = rememberedGI(value).probe
    return chooseGI(value, 'probe', Boolean(probe?.enabled && (value.gi || value.toonGI?.enabled)))
  }
  return value
}
