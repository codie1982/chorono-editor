import { MAX_FLUID_PARTICLES } from '../FluidLimits'
import { FluidKernel, latticeAreaM2 } from '../FluidKernel'
import type { FluidSurfaceBasis, FluidSurfaceSettings } from './FluidSurfaceGeometry'
import { MAX_FLUID_SURFACE_GRID_SAMPLES, MAX_FLUID_SURFACE_SPLAT_VISITS } from './FluidSurfaceLimits'

/** One source-local uniformly anchored sample grid. Array rows use the
 * declared column stride. outer rows and columns are outside all support. */
export interface FluidSurfaceField {
  readonly values: Float64Array
  readonly columns: number
  readonly rows: number
  /** Global local-space cell origin in integer grid coordinates. */
  readonly firstColumn: number
  readonly firstRow: number
  readonly cellPx: number
  readonly edgeInset: number
}

/**
 * Handbook v1.1 p.31: sample F(x)=Σ(m/ρ0)W(x−xi,R). Positions are borrowed
 * world metres. Each center is converted to local px once. Kernel distance
 * is measured in m², weighting by the same per-particle area as G3.
 * The field is dimensionless. Samples and support-box work are admitted
 * before dense allocation. No change is made to the input playback data.
 */
export function sampleFluidSurface(positionsM: Float32Array, basis: FluidSurfaceBasis,
  settings: FluidSurfaceSettings): FluidSurfaceField | undefined {
  const { spacingM, pixelsPerMeter: ppm, originPx } = basis
  const { radiusPx, cellPx, threshold } = settings
  if (positionsM.length % 2 || positionsM.length > 2 * MAX_FLUID_PARTICLES
    || ![spacingM, radiusPx, cellPx, threshold, ppm].every(value => Number.isFinite(value) && value > 0)
    || ![originPx.x, originPx.y].every(Number.isFinite)) {
    throw new RangeError('Invalid Metaball source, radius, threshold or cell size.')
  }
  if (!positionsM.length) return undefined
  const kernel = new FluidKernel(radiusPx / ppm)
  const area = latticeAreaM2(spacingM)
  const peak = kernel.weight(0) * area * (positionsM.length / 2)
  if (!(peak > 0) || !Number.isFinite(peak)) throw new RangeError('Invalid Metaball kernel units.')
  const local = new Float64Array(positionsM.length)
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
  let supportVisits = 0
  for (let index = 0; index < positionsM.length; index += 2) {
    const x = positionsM[index] * ppm - originPx.x
    const y = positionsM[index + 1] * ppm - originPx.y
    const minX = Math.ceil((x - radiusPx) / cellPx), maxX = Math.floor((x + radiusPx) / cellPx)
    const minY = Math.ceil((y - radiusPx) / cellPx), maxY = Math.floor((y + radiusPx) / cellPx)
    if (![minX, minY, maxX, maxY].every(Number.isSafeInteger)) throw new RangeError('Metaball coordinates exceed the sample grid range.')
    supportVisits += Math.max(0, 1 + maxX - minX) * Math.max(0, 1 + maxY - minY)
    left = Math.min(left, minX)
    right = Math.max(right, maxX)
    top = Math.min(top, minY)
    bottom = Math.max(bottom, maxY)
    local[index] = x
    local[index + 1] = y
  }
  // Reserve one zero-valued row and column on every side for closed contours.
  const columns = 3 + right - left, rows = 3 + bottom - top
  if (columns * rows > MAX_FLUID_SURFACE_GRID_SAMPLES) throw new RangeError('Metaball grid exceeds its sample capacity. Use a larger cell size.')
  if (supportVisits > MAX_FLUID_SURFACE_SPLAT_VISITS) throw new RangeError('Metaball field exceeds its kernel work capacity. Use a larger cell size or smaller radius.')
  const magnitude = Math.max(cellPx, Math.abs((left - 1) * cellPx), Math.abs((right + 1) * cellPx),
    Math.abs((top - 1) * cellPx), Math.abs((bottom + 1) * cellPx))
  // At least four Float32 rounding units keep edge intersections distinct
  // even at an exact-iso corner. Reject a grid that cannot retain precision
  // in the promised local-pixel representation.
  const edgeInset = Math.max(1 / 65_536, magnitude * 2 ** -21 / cellPx)
  if (!Number.isFinite(Math.fround(magnitude)) || edgeInset > 1 / 16) throw new RangeError('Metaball grid exceeds local-pixel precision.')
  const grid: FluidSurfaceField = {
    values: new Float64Array(columns * rows), columns, rows, firstColumn: left - 1, firstRow: top - 1, cellPx, edgeInset,
  }
  for (let index = 0; index < local.length; index += 2) splat(grid, local[index], local[index + 1], radiusPx, ppm, kernel, area)
  return grid
}

/** Visit only a single particle's admitted local support rectangle. */
function splat(grid: FluidSurfaceField, x: number, y: number, radiusPx: number, ppm: number, kernel: FluidKernel, area: number): void {
  const { cellPx, columns, firstColumn, firstRow, values } = grid
  const left = Math.ceil((x - radiusPx) / cellPx), right = Math.floor((x + radiusPx) / cellPx)
  const top = Math.ceil((y - radiusPx) / cellPx), bottom = Math.floor((y + radiusPx) / cellPx)
  for (let row = top; row <= bottom; row++) {
    const dy = (row * cellPx - y) / ppm
    const offset = (row - firstRow) * columns - firstColumn
    for (let column = left; column <= right; column++) {
      const dx = (column * cellPx - x) / ppm
      values[offset + column] += area * kernel.weight(dx * dx + dy * dy)
    }
  }
}
