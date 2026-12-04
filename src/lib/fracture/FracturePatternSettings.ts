import type { FracturePattern } from '@/lib/types/fracture'
import { FRACTURE_MAX_SITE_COUNT } from './FractureVariableDistribution'

/** Validate and canonicalize a persisted convex-cell fracture profile. Angles
 * are clockwise source-local degrees and whole turns represent one orientation.
 * Cell limits apply before clipping, preserving the shared geometry budget. */
export function normalizeFracturePattern(pattern: FracturePattern): FracturePattern {
  if (pattern?.schemaVersion !== 1 || !Number.isFinite(pattern.angleDeg)) throw new Error('Choose a supported fracture pattern and angle.')
  const angleDeg = ((pattern.angleDeg % 360) + 360) % 360
  const header = { schemaVersion: 1 as const, angleDeg }
  if (pattern.kind === 'grid' || pattern.kind === 'brick') {
    const { rows, columns } = pattern
    const cellCount = rows * columns + (pattern.kind === 'brick' ? Math.floor(rows / 2) : 0)
    if (!countInRange(rows, 1) || !countInRange(columns, 1) || cellCount < 2 || cellCount > FRACTURE_MAX_SITE_COUNT) {
      throw new Error('Set rows and columns to create 2–100 cells, including staggered brick ends.')
    }
    return { ...header, kind: pattern.kind, rows, columns }
  }
  if (pattern.kind === 'angled') {
    if (!countInRange(pattern.bands, 2)) throw new Error('Angled cuts need 2–100 bands.')
    return { ...header, kind: pattern.kind, bands: pattern.bands }
  }
  if (pattern.kind === 'wood') {
    if (!countInRange(pattern.count, 2) || !Number.isFinite(pattern.stretch) || pattern.stretch < 1 || pattern.stretch > 16)
      throw new Error('Wood needs 2–100 cells and a grain stretch of 1–16.')
    return { ...header, kind: pattern.kind, count: pattern.count, stretch: pattern.stretch }
  }
  if (pattern.kind === 'glass') {
    if (!countInRange(pattern.spokes, 3, 64)) throw new Error('Glass needs 3–64 radial spokes.')
    const center = pattern.center
    if (center && (typeof center.helperId !== 'string' || !center.helperId || center.helperId.length > 128)) {
      throw new Error('Choose a valid Point for the Glass center.')
    }
    return { ...header, kind: pattern.kind, spokes: pattern.spokes, ...(center ? { center: { helperId: center.helperId } } : {}) }
  }
  throw new Error('Choose a supported fracture pattern.')
}

/** Validate an integer count at the edit/portable admission boundary. */
function countInRange(value: number, min: number, max = FRACTURE_MAX_SITE_COUNT): boolean {
  return Number.isSafeInteger(value) && value >= min && value <= max
}
