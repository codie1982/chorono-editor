import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { Asset } from '@/lib/types'
import type { PhysicsRegionPx } from '@/lib/types/physics'

/** Portable, solver-free display binding shared by planar Liquid and Smoke.
 * Geometry is carried by the typed asset and drawn relative to originPx. */
export interface SimulationLayerPlaybackBinding {
  readonly schemaVersion: 1
  readonly assetId: string
  readonly recipeHash: string
  readonly generationId: string
  readonly startTimeMs: number
  readonly originPx: Readonly<Vec2>
}

/** Validate sparse asset metadata. Decoder validity is checked by the binary
 * owner when a render consumer acquires the asset. */
export function isSimulationLayerPlayback(binding: SimulationLayerPlaybackBinding,
  types: ReadonlyMap<string, Asset['type']>, expected: Asset['type']): boolean {
  return !!binding && binding.schemaVersion === 1 && simulationId(binding.generationId)
    && /^[0-9a-f]{16}$/.test(binding.recipeHash) && simulationRange(binding.startTimeMs, 0, Number.MAX_SAFE_INTEGER)
    && !!binding.originPx && simulationRange(binding.originPx.x, -32768, 32768)
    && simulationRange(binding.originPx.y, -32768, 32768) && types.get(binding.assetId) === expected
}

/** Prefer an axis-aligned world region in signed composition pixels. */
export function isSimulationRegion(region: PhysicsRegionPx | undefined): region is PhysicsRegionPx {
  return !!region && simulationRange(region.x, -32768, 32768) && simulationRange(region.y, -32768, 32768)
    && simulationRange(region.width, 1, 16384) && simulationRange(region.height, 1, 16384)
}

/** Bounds include exact edges; a nested region must fit on both axes. */
export function simulationRegionContains(outer: PhysicsRegionPx, inner: PhysicsRegionPx): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width
    && inner.y + inner.height <= outer.y + outer.height
}

/** Bounded nonempty stable source ID. */
export function simulationId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
}

/** Reject non-finite authored values before conversion into a solver recipe. */
export function simulationRange(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max
}
