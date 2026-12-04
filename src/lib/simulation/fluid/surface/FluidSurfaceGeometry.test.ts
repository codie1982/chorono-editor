import { describe, expect, it } from 'vitest'
import { ringArea, ringContains } from '@/lib/geometry/planar/contours'
import { traceFluidSurface } from './FluidSurfaceContours'
import { buildFluidSurface, type FluidSurfaceGeometry } from './FluidSurfaceGeometry'

const basis = { pixelsPerMeter: 10, spacingM: 1, originPx: { x: 40, y: 40 } }

function meshArea(mesh: FluidSurfaceGeometry): number {
  const { positionsPx: xy, indices } = mesh
  let area = 0
  for (let i = 0; i < indices.length; i += 3) {
    const a = 2 * indices[i], b = 2 * indices[i + 1], c = 2 * indices[i + 2]
    const cross = (xy[b] - xy[a]) * (xy[c + 1] - xy[a + 1]) - (xy[b + 1] - xy[a + 1]) * (xy[c] - xy[a])
    expect(cross).toBeGreaterThan(0)
    area += cross / 2
  }
  return area
}

describe('G4 derived Metaball geometry', () => {
  it('approximates the analytic single-drop radius and symmetry on an exact iso grid', () => {
    const fieldAtHalfSupport = 64 / 51 * (10 / 12) ** 2 * (1 - .25) ** 3
    const samples = new Float32Array([5, 5])
    const settings = { radiusPx: 12, threshold: fieldAtHalfSupport, cellPx: .25 }
    const result = buildFluidSurface(samples, basis, settings)
    expect(result).toEqual(buildFluidSurface(samples, basis, settings))
    expect(samples).toEqual(Float32Array.of(5, 5))
    expect([result.islands, result.holes]).toEqual([1, 0])
    const ring = result.rings[0]
    expect(new Set(ring.map(({ x, y }) => `${x},${y}`)).size).toBe(ring.length)
    expect(Math.min(...ring.map(p => p.x))).toBeCloseTo(4, 4)
    expect(Math.max(...ring.map(p => p.x))).toBeCloseTo(16, 4)
    expect(Math.min(...ring.map(p => p.y))).toBeCloseTo(4, 4)
    expect(Math.max(...ring.map(p => p.y))).toBeCloseTo(16, 4)
    const exactArea = Math.PI * 36
    expect(Math.abs(meshArea(result) / exactArea - 1)).toBeLessThan(.003)
    expect(meshArea(result)).toBeCloseTo(ringArea(ring), 7)
    expect(result.gridSamples).toBe(99 ** 2)
  })

  it('merges below the independently known midpoint and splits above it', () => {
    const points = Float32Array.of(0, 0, 24, 0)
    const frameBasis = { pixelsPerMeter: 1, spacingM: 24, originPx: { x: 0, y: 0 } }
    const options = { radiusPx: 20, threshold: .65, cellPx: 1 }
    const midpoint = 2 * 64 / 51 * (24 / 20) ** 2 * (1 - .6 ** 2) ** 3
    expect(midpoint).toBeGreaterThan(.65)
    expect(midpoint).toBeLessThan(1.2)
    const joined = buildFluidSurface(points, frameBasis, options)
    const split = buildFluidSurface(points, frameBasis, { ...options, threshold: 1.2 })
    expect([joined.islands, split.islands]).toEqual([1, 2])
    expect(joined.rings.some(ring => ringContains(ring, { x: 12, y: 0 }))).toBe(true)
    expect(split.rings.some(ring => ringContains(ring, { x: 12, y: 0 }))).toBe(false)
    const coarse = buildFluidSurface(points, frameBasis, { ...options, cellPx: 8 })
    expect(coarse.gridSamples).toBeLessThan(joined.gridSamples)
    expect(coarse.positionsPx.length).toBeLessThan(joined.positionsPx.length)
  })

  it('preserves hole winding, excludes hole area from triangles and admits nested islands', () => {
    const outer: number[] = []
    const frameBasis = { pixelsPerMeter: 1, spacingM: 8, originPx: { x: 0, y: 0 } }
    const options = { radiusPx: 8, threshold: .45, cellPx: .5 }
    for (let i = 0; i < 12; i++) outer.push(16 * Math.cos(i * Math.PI / 6), 16 * Math.sin(i * Math.PI / 6))
    const result = buildFluidSurface(Float32Array.from(outer), frameBasis, options)
    const nested = buildFluidSurface(Float32Array.from([...outer, 0, 0]), frameBasis, options)
    expect([result.islands, result.holes]).toEqual([1, 1])
    expect([nested.islands, nested.holes]).toEqual([2, 1])
    const areas = nested.rings.map(ringArea)
    expect(areas.map(Math.sign)).toEqual([1, -1, 1])
    expect(meshArea(nested)).toBeCloseTo(areas.reduce((sum, area) => sum + area, 0), 7)
    expect(meshArea(nested) - meshArea(result)).toBeCloseTo(areas[2], 7)
  })

  it('selects the bilinear saddle topology for both diagonal masks and exact ties', () => {
    for (const [a, b] of [[5, 10], [6, 9]]) {
      const evaluate = (value: number) => {
        const values = new Float64Array(16)
        values[a] = value
        values[b] = value
        return traceFluidSurface({ values, columns: 4, rows: 4, firstColumn: 0, firstRow: 0, cellPx: 1, edgeInset: 1 / 65_536 }, 1)
      }
      expect(evaluate(1.5)).toHaveLength(2)
      expect(evaluate(2)).toHaveLength(2)
      expect(evaluate(3)).toHaveLength(1)
    }
  })

  it('handles empty and below-isovalue states, rejecting out-of-budget samples and malformed input', () => {
    const settings = { radiusPx: 10, threshold: 1, cellPx: 1 }
    const empty = buildFluidSurface(new Float32Array(), basis, settings)
    expect([empty.rings.length, empty.indices.length, empty.gridSamples]).toEqual([0, 0, 0])
    const invisible = buildFluidSurface(Float32Array.of(5, 5), basis, { ...settings, threshold: 10 })
    expect([invisible.rings.length, invisible.indices.length]).toEqual([0, 0])
    expect(() => buildFluidSurface(Float32Array.of(5, 5), basis, { ...settings, cellPx: .001 })).toThrow(/sample capacity/)
    expect(() => buildFluidSurface(new Float32Array(1024).fill(5), basis, { ...settings, radiusPx: 100 })).toThrow(/kernel work/)
    expect(() => buildFluidSurface(Float32Array.of(Infinity, 5), basis, settings)).toThrow(/coordinate/)
    expect(() => buildFluidSurface(Float32Array.of(5), basis, settings)).toThrow(/Invalid Metaball/)
  })
})
