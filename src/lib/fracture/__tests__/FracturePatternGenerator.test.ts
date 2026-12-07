import { describe, expect, it } from 'vitest'
import { newImageLayer, newSplineLayerFromData } from '@/lib/defaults'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { containsMesh2DPoint } from '@/lib/geometry/mesh2d'
import { mergeSplineData } from '@/lib/spline/factory/mergeSplineData'
import { transformSplineData } from '@/lib/spline/geometry/transformSplineData'
import { createCircleSpline } from '@/lib/spline/primitives/createCircleSpline'
import { buildSplineData } from '@/lib/spline/util/buildSplineData'
import type { FracturePattern, FracturePoint2D, FractureRegionGeneration } from '@/lib/types/fracture'
import { generateFracturePattern } from '../FracturePatternGenerator'
import { FractureRegionManifestValidator } from '../FractureRegionManifestValidator'
import { FractureSourceRegionCompiler } from '../FractureSourceRegionCompiler'

const compiler = new FractureSourceRegionCompiler()
const header = { schemaVersion: 1 as const, angleDeg: 0 }
const source = compiler.compile(newImageLayer('sample', 120, 80))

/** Generate through the pure production compiler, then validate portable output. */
function run(pattern: FracturePattern, options: {
  readonly seed?: number
  readonly region?: typeof source
  readonly centerLocal?: FracturePoint2D
} = {}) {
  const generation = generateFracturePattern({
    generationId: 'pattern-fixture', sourceOwnerId: 'panel', sourceRegion: options.region ?? source,
    seed: options.seed ?? 42, pattern, centerLocal: options.centerLocal,
    geometryAuthoring: { schemaVersion: 1, sourceFingerprint: '0000000000000000', minimumAreaRatio: 0, pattern },
  })
  expect(() => new FractureRegionManifestValidator().validate(generation)).not.toThrow()
  return generation
}

/** Independent sum over realized pieces and independent area-order evidence. */
function areas(generation: FractureRegionGeneration): number[] {
  return generation.fragments.map(fragment => fragment.areaPx2).sort((a, b) => a - b)
}

/** Compare all realized visible pieces by their median axis-aligned aspect. */
function medianAspect(generation: FractureRegionGeneration): number {
  const ratios = generation.fragments.map(({ boundsPx: box }) =>
    (box.maxX - box.minX) / (box.maxY - box.minY)).sort((a, b) => a - b)
  return ratios[Math.floor(ratios.length / 2)]
}

describe('source-local fracture patterns', () => {
  it('fills a 120×80 image with exactly eight 1,200 px² Grid pieces and retains texture addressing', () => {
    const pattern = { ...header, kind: 'grid' as const, rows: 2, columns: 4 }
    const region = { ...source, geometry: { ...source.geometry, textureWrap: 'repeat' as const,
      textureReferenceBounds: { x: 0, y: 0, width: 120, height: 80 } } }
    const original = JSON.stringify(region)
    const grid = run(pattern, { region })
    expect(grid.algorithm).toEqual({ id: 'pattern-region', version: '1', compilerVersion: 1 })
    expect(grid.requestedFragmentCount).toBe(8)
    expect(areas(grid)).toEqual(Array(8).fill(1200))
    grid.fragments.forEach(({ geometry }) => {
      expect(geometry.textureWrap).toBe('repeat')
      expect(geometry.textureReferenceBounds).toEqual(region.geometry.textureReferenceBounds)
      for (let i = 0; i < geometry.positions.length; i += 2) {
        expect(geometry.uvs[i]).toBeCloseTo(geometry.positions[i] / 120, 9)
        expect(geometry.uvs[i + 1]).toBeCloseTo(geometry.positions[i + 1] / 80, 9)
      }
    })
    expect(run({ ...pattern, angleDeg: -360 }, { region })).toEqual(grid)
    expect(JSON.stringify(region)).toBe(original)
  })

  it('staggered Brick retains both end half-blocks and the exact material area', () => {
    const brick = run({ ...header, kind: 'brick', rows: 2, columns: 4 })
    expect(areas(brick)).toEqual([600, 600, ...Array(7).fill(1200)])
    expect(brick.fragments.filter(part => part.boundsPx.minY === 0).map(part => part.boundsPx.minX))
      .toEqual([0, 30, 60, 90])
    expect(brick.fragments.filter(part => part.boundsPx.minY === 40).map(part => part.boundsPx.minX))
      .toEqual([0, 15, 45, 75, 105])
    expect(brick.fragments.reduce((sum, part) => sum + part.areaPx2, 0)).toBe(9600)
  })

  it('uses the authored Angled line heading and preserves coverage for a rotated Grid', () => {
    const angled = run({ ...header, kind: 'angled', bands: 2, angleDeg: 45 })
    expect(areas(angled)[0]).toBeCloseTo(4800, 7)
    expect(areas(angled)[1]).toBeCloseTo(4800, 7)
    // The 45° line through (60,40) crosses the top/bottom at (20,0)/(100,80).
    for (const part of angled.fragments) {
      const ring = part.boundaryRings[0].points
      expect(ring.some(point => Math.hypot(point.x - 20, point.y) < 1e-8)).toBe(true)
      expect(ring.some(point => Math.hypot(point.x - 100, point.y - 80) < 1e-8)).toBe(true)
    }
    const rotated = run({ ...header, kind: 'grid', rows: 2, columns: 3, angleDeg: 31 })
    expect(rotated.fragments.reduce((sum, part) => sum + part.areaPx2, 0)).toBeCloseTo(9600, 6)
  })

  it('preserves seeded Wood sites while the grain-aligned metric changes the cell geometry', () => {
    const wood = { ...header, kind: 'wood' as const, count: 25, stretch: 6 }
    const region = compiler.compile(newImageLayer('grain', 300, 300))
    const horizontal = run(wood, { region })
    const vertical = run({ ...wood, angleDeg: 90 }, { region })
    const equal = run({ ...wood, stretch: 1 }, { region })
    expect(run(wood, { region })).toEqual(horizontal)
    expect(horizontal.seeds).toEqual(vertical.seeds)
    expect(horizontal.seeds).toEqual(equal.seeds)
    expect(run(wood, { region, seed: 43 }).seeds).not.toEqual(horizontal.seeds)
    expect(medianAspect(horizontal)).toBeGreaterThan(medianAspect(equal) * 1.3)
    expect(medianAspect(vertical)).toBeLessThan(medianAspect(equal) / 1.3)
    expect(horizontal.fragments.reduce((sum, part) => sum + part.areaPx2, 0)).toBeCloseTo(90000, 5)
  })

  it('makes shared Wood boundaries the independent anisotropic bisector', () => {
    const stretch = 4
    const wood = run({ ...header, kind: 'wood', count: 2, stretch })
    const [left, right] = wood.fragments
    const [siteA, siteB] = wood.seeds
    const matching = left.boundaryRings[0].points.filter(point => right.boundaryRings[0].points.some(other =>
      Math.hypot(point.x - other.x, point.y - other.y) < 1e-8))
    expect(matching.length).toBeGreaterThanOrEqual(2)
    const metric = (point: FracturePoint2D, site: FracturePoint2D) =>
      ((point.x - site.x) / stretch) ** 2 + (point.y - site.y) ** 2
    matching.forEach(point => expect(metric(point, siteA)).toBeCloseTo(metric(point, siteB), 6))
  })

  it('matches an off-center Glass Point and covers far corners with the three-spoke secant', () => {
    const four = { ...header, kind: 'glass' as const, spokes: 4, center: { helperId: 'center' } }
    expect(areas(run(four, { centerLocal: { x: 25, y: 20 } }))).toEqual([500, 1500, 1900, 5700])
    expect(areas(run(four, { centerLocal: { x: 500, y: 40 } }))).toEqual([4800, 4800])
    const nearCorner = run({ ...four, spokes: 3 }, { centerLocal: { x: 10, y: 5 } })
    expect(nearCorner.fragments).toHaveLength(3)
    expect(nearCorner.fragments.reduce((sum, part) => sum + part.areaPx2, 0)).toBeCloseTo(9600, 6)
    expect(() => run({ ...four, spokes: 3 }, { centerLocal: { x: 500, y: 40 } })).toThrow(/multiple occupied cells/i)
  })

  it('preserves holes and disconnected islands, with one representative per occupied cell', () => {
    const donut = mergeSplineData(createCircleSpline({ radius: 40 }), createCircleSpline({ radius: 12 }))
    const island = transformSplineData(createCircleSpline({ radius: 12 }), Matrix2D.translation(90, 0))
    const data = mergeSplineData(donut, island)
    data.fillRule = 'evenodd'
    const region = compiler.compile(newSplineLayerFromData(data))
    const sliced = run({ ...header, kind: 'grid', rows: 2, columns: 1 }, { region })
    expect(sliced.seeds).toHaveLength(2)
    expect(sliced.fragments).toHaveLength(4)
    expect(sliced.fragments.filter(part => part.containsSeed)).toHaveLength(2)
    expect(sliced.fragments.every(part => !containsMesh2DPoint(part.geometry, 0, 0))).toBe(true)
    expect(sliced.fragments.every(part => !containsMesh2DPoint(part.geometry, 60, 0))).toBe(true)
    expect(sliced.fragments.reduce((sum, part) => sum + part.areaPx2, 0)).toBeCloseTo(region.areaPx2, 6)
  })

  it('does not fill the missing quadrant of a simple concave outline', () => {
    const anchors = [[0, 0], [120, 0], [120, 30], [40, 30], [40, 80], [0, 80]]
      .map(([x, y]) => ({ x, y, type: 'corner' as const }))
    const data = buildSplineData({ kind: 'custom', name: 'L contour', contours: [{ closed: true, anchors }] })
    const region = compiler.compile(newSplineLayerFromData(data))
    const sliced = run({ ...header, kind: 'grid', rows: 2, columns: 2 }, { region })
    expect(areas(sliced)).toEqual([1600, 1800, 2200])
    expect(sliced.seeds).toHaveLength(3)
    expect(sliced.fragments.every(part => !containsMesh2DPoint(part.geometry, 80, 40))).toBe(true)
  })
})
