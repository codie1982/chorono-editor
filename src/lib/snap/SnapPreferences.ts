import { DEFAULT_SNAP_RADIUS_PX } from './SnapEngine'
import type { GridPreferencesStorage } from './ViewportGridPreferences'
import { geometryLabels, type GeometryKind } from './geometryTargets'

export const snapProfiles = ['Basic', 'Animation', 'Technical Drawing', 'Vector Design', 'Pixel Art', 'Custom'] as const
export type SnapProfile = typeof snapProfiles[number]
export const geometryKinds = Object.keys(geometryLabels) as GeometryKind[]
export interface SnapPrecision {
  profile: SnapProfile
  geometry: GeometryKind[]
  locked: boolean
  priority: 'nearest' | 'geometry' | 'anchors'
  spacing: boolean
  fraction: number
}

/** Interaction settings in CSS pixels, degrees and percentages. Grid display
 * has its own compatible record. Neither record enters project source. */
export interface SnapPreferences {
  enabled: boolean
  radiusPx: number
  targets: Record<'grid' | 'objects' | 'parent' | 'points' | 'guides' | 'pixel' | 'vertex' | 'segment', boolean>
  angle: { enabled: boolean; stepDeg: number }
  scale: { enabled: boolean; stepPercent: number }
  precision?: SnapPrecision
}

export const basicPrecision: SnapPrecision = {
  profile: 'Basic', geometry: [], locked: true, priority: 'nearest', spacing: false, fraction: .5,
}

export const DEFAULT_SNAP_PREFERENCES: SnapPreferences = {
  enabled: true,
  radiusPx: DEFAULT_SNAP_RADIUS_PX,
  precision: basicPrecision,
  targets: { grid: false, objects: true, parent: false, points: true, guides: true, pixel: false, vertex: true, segment: true },
  angle: { enabled: false, stepDeg: 15 },
  scale: { enabled: false, stepPercent: 5 },
}

/** Profiles apply actual target sets. The Custom label leaves authored settings
 * alone. Grid visibility is independent, including when choosing Pixel Art. */
export function snapProfile(profile: SnapProfile, current: SnapPreferences): SnapPreferences {
  const common = DEFAULT_SNAP_PREFERENCES
  const precision = { ...basicPrecision, profile }
  const next = { ...common, precision, enabled: current.enabled }
  if (profile === 'Custom') return { ...current, precision: { ...(current.precision ?? basicPrecision), profile } }
  if (profile === 'Pixel Art') return { ...next, targets: {
    pixel: true, objects: false, parent: false, points: false, guides: false, grid: false, vertex: false, segment: false } }
  if (profile === 'Animation') return { ...next, angle: { enabled: true, stepDeg: 15 }, scale: { enabled: true, stepPercent: 5 },
    precision: { ...precision, geometry: ['pivot', 'center', 'endpoint'], spacing: true } }
  if (profile === 'Technical Drawing') return { ...next,
    precision: { ...precision, geometry: ['endpoint', 'midpoint', 'perpendicular', 'intersection', 'quadrant', 'tangent', 'center'], spacing: true } }
  if (profile === 'Vector Design') return { ...next,
    precision: { ...precision, geometry: ['anchor', 'handle', 'midpoint', 'intersection', 'normal', 'endpoint'] } }
  return next
}

/** Validate optional v1 precision choices. Unknown IDs and duplicates are
 * dropped while legacy records continue to resolve with the same targets. */
function readPrecision(value: Partial<SnapPrecision> | undefined): SnapPrecision {
  if (!value) return basicPrecision
  return {
    profile: value.profile && snapProfiles.includes(value.profile) ? value.profile : 'Custom',
    geometry: Array.isArray(value.geometry) ? Array.from(new Set(value.geometry.filter(kind => geometryKinds.includes(kind)))) : [],
    locked: value.locked !== false,
    priority: value.priority === 'geometry' || value.priority === 'anchors' ? value.priority : 'nearest',
    spacing: value.spacing === true,
    fraction: typeof value.fraction === 'number' && value.fraction >= 0 && value.fraction <= 1 ? value.fraction : .5,
  }
}

/** Limits shared by live setters and the preferences reader. */
export const SNAP_LIMITS = { radiusPx: 30, stepDeg: 180, stepPercent: 100 } as const

/** Accept finite values in the same range used by the live controls. */
export function validSnapValue(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= max
}

/** Read the owning workspace's versioned record. Existing desktop installs
 * stored only the master switch, which supplies a fallback for that field. */
export function readSnapPreferences(storage: GridPreferencesStorage, gridKey: string): SnapPreferences {
  const defaults = DEFAULT_SNAP_PREFERENCES
  let enabled = defaults.enabled
  try {
    const legacy = storage.getItem(gridKey + ':enabled')
    if (legacy === 'true' || legacy === 'false') enabled = legacy === 'true'
    const saved = JSON.parse(storage.getItem(gridKey + ':snap') ?? 'null')
    if (saved?.version !== 1) return { ...defaults, enabled }
    const boolean = (value: unknown, fallback: boolean) => typeof value === 'boolean' ? value : fallback
    const targets = { ...defaults.targets }
    for (const key of Object.keys(targets) as Array<keyof typeof targets>) targets[key] = boolean(saved.targets?.[key], targets[key])
    return {
      enabled: boolean(saved.enabled, enabled),
      radiusPx: validSnapValue(saved.radiusPx, SNAP_LIMITS.radiusPx) ? saved.radiusPx : defaults.radiusPx,
      targets,
      precision: readPrecision(saved.precision),
      angle: {
        enabled: boolean(saved.angle?.enabled, defaults.angle.enabled),
        stepDeg: validSnapValue(saved.angle?.stepDeg, SNAP_LIMITS.stepDeg) ? saved.angle.stepDeg : defaults.angle.stepDeg,
      },
      scale: {
        enabled: boolean(saved.scale?.enabled, defaults.scale.enabled),
        stepPercent: validSnapValue(saved.scale?.stepPercent, SNAP_LIMITS.stepPercent) ? saved.scale.stepPercent : defaults.scale.stepPercent,
      },
    }
  } catch { return { ...defaults, enabled } }
}

/** Serialize only interaction preferences. A denied write leaves the live
 * workspace settings usable and the older grid record intact. */
export function writeSnapPreferences(storage: GridPreferencesStorage, gridKey: string, { enabled, radiusPx, targets, angle, scale, precision }: SnapPreferences) {
  try { storage.setItem(gridKey + ':snap', JSON.stringify({ version: 1, enabled, radiusPx, targets, angle, scale, precision })) }
  catch { /* Keep session preferences in memory. */ }
}
