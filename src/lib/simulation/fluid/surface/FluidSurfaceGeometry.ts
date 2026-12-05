import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { traceFluidSurface } from './FluidSurfaceContours'
import { sampleFluidSurface } from './FluidSurfaceField'
import { meshFluidSurface } from './FluidSurfaceMesh'

export { FLUID_SURFACE_PEAK_BYTES } from './FluidSurfaceLimits'

/** Cached fluid samples are X-right/Y-down composition world metres. */
export interface FluidSurfaceBasis {
  readonly pixelsPerMeter: number
  readonly spacingM: number
  readonly originPx: Readonly<Vec2>
}

/** The compact kernel support radius and grid step are in local pixels.
 * Threshold is the dimensionless normalized field isovalue. */
export interface FluidSurfaceSettings {
  readonly radiusPx: number
  readonly threshold: number
  readonly cellPx: number
}

/** Detached render geometry. Open ring arrays omit the duplicate last point.
 * Winding is positive for outer rings and negative for holes. Triangles
 * have positive area and share the same Float32 local pixels as the outline. */
export interface FluidSurfaceGeometry {
  readonly rings: readonly (readonly Vec2[])[]
  readonly positionsPx: Float32Array
  readonly indices: Uint32Array
  readonly islands: number
  readonly holes: number
  readonly gridSamples: number
}

/**
 * Derive a variable-topology 2D Metaball surface from a borrowed G3 playback
 * sample, per handbook v1.1 p.31 and pp.47–49. Only the caller owns caching,
 * invalidation and material. Empty or under-threshold input yields empty
 * geometry. Excessive sample, work or contour budgets fail explicitly
 * without coarsening the requested cell size or altering source particles.
 */
export function buildFluidSurface(positionsM: Float32Array, basis: FluidSurfaceBasis,
  settings: FluidSurfaceSettings): FluidSurfaceGeometry {
  const grid = sampleFluidSurface(positionsM, basis, settings)
  const rings = grid ? traceFluidSurface(grid, settings.threshold) : []
  return { ...meshFluidSurface(rings), gridSamples: grid?.values.length ?? 0 }
}
