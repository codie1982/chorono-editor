import { DEFAULT_SNAP_RADIUS_PX } from './SnapEngine'
import type { GridPreferencesStorage } from './ViewportGridPreferences'

/** Interaction settings in CSS pixels, degrees and percentages. Grid display
 * has its own compatible record. Neither record enters project source. */
export interface SnapPreferences {
  enabled: boolean
  radiusPx: number
  targets: Record<'grid' | 'objects' | 'parent' | 'points' | 'guides' | 'pixel' | 'vertex' | 'segment', boolean>
  angle: { enabled: boolean; stepDeg: number }
  scale: { enabled: boolean; stepPercent: number }
}

export const DEFAULT_SNAP_PREFERENCES: SnapPreferences = {
  enabled: true,
  radiusPx: DEFAULT_SNAP_RADIUS_PX,
  targets: { grid: false, objects: true, parent: false, points: true, guides: true, pixel: false, vertex: true, segment: true },
  angle: { enabled: false, stepDeg: 15 },
  scale: { enabled: false, stepPercent: 5 },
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
export function writeSnapPreferences(storage: GridPreferencesStorage, gridKey: string, { enabled, radiusPx, targets, angle, scale }: SnapPreferences) {
  try { storage.setItem(gridKey + ':snap', JSON.stringify({ version: 1, enabled, radiusPx, targets, angle, scale })) }
  catch { /* Keep session preferences in memory. */ }
}
