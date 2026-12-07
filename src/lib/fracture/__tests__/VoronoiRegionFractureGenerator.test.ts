import { describe, expect, it } from 'vitest'
import { newRectLayer, newSplineLayerFromData, newStarLayer } from '@/lib/defaults'
import { mergeSplineData } from '@/lib/spline/factory/mergeSplineData'
import { createCircleSpline } from '@/lib/spline/primitives/createCircleSpline'
import { FractureSourceRegionCompiler } from '../FractureSourceRegionCompiler'
import { FractureRegionManifestValidator } from '../FractureRegionManifestValidator'
import { VoronoiRegionFractureGenerator } from '../VoronoiRegionFractureGenerator'

describe('VoronoiRegionFractureGenerator', () => {
  const sourceCompiler = new FractureSourceRegionCompiler()
  const generator = new VoronoiRegionFractureGenerator()
  const validator = new FractureRegionManifestValidator()

  it('generates deterministic portable topology for a concave source', () => {
    const sourceRegion = sourceCompiler.compile({ ...newStarLayer(), id: 'star-source' })
    const input = {
      generationId: 'star-region-generation',
      sourceOwnerId: 'star-source',
      sourceRegion,
      fragmentCount: 8,
      seed: 42,
      minimumAreaRatio: 0,
    }
    const first = generator.generate(input)
    const second = generator.generate(input)

    expect(second).toEqual(first)
    expect(first).toMatchObject({
      schemaVersion: 2,
      requestedFragmentCount: 8,
      source: { ownerId: 'star-source', areaPx2: sourceRegion.areaPx2 },
      algorithm: { id: 'd3-delaunay-region', compilerVersion: 1 },
    })
    expect(first.seeds).toHaveLength(8)
    expect(first.fragments.length).toBeGreaterThanOrEqual(8)
    expect(first.fragments.filter(fragment => fragment.containsSeed)).toHaveLength(8)
    expect(first.adjacency.length).toBeGreaterThan(0)
    expect(first.fragments.reduce((sum, fragment) => sum + fragment.areaPx2, 0))
      .toBeCloseTo(sourceRegion.areaPx2, 5)
    expect(() => validator.validate(first)).not.toThrow()
  })

  it('partitions the default rectangle exactly at the seed-one two-site bisector', () => {
    const layer = { ...newRectLayer(), id: 'two-site-source' }
    const sourceRegion = sourceCompiler.compile(layer)
    const input = { generationId: 'two-site-region', sourceOwnerId: layer.id, sourceRegion, fragmentCount: 2, seed: 1 }
    const result = generator.generate(input)
    expect(result.generationAttempt).toBe(0)
    expect(result.fragments).toHaveLength(2)
    const [first, second] = result.fragments
    const shared = first.boundaryRings[0].points.filter(point => second.boundaryRings[0].points.some(peer =>
      Math.hypot(peer.x - point.x, peer.y - point.y) < 1e-8))
    expect(shared.length).toBeGreaterThanOrEqual(2)
    const [a, b] = result.seeds
    shared.forEach(({ x, y }) => expect((x - a.x) ** 2 + (y - a.y) ** 2).toBeCloseTo((x - b.x) ** 2 + (y - b.y) ** 2, 5))
    const ring = sourceRegion.rings[0].points
    const sourceArea = ring.reduce((area, point, index) =>
      area + (point.x * ring[(index + 1) % ring.length].y - point.y * ring[(index + 1) % ring.length].x) / 2, 0)
    expect(result.fragments.reduce((sum, fragment) => sum + fragment.areaPx2, 0)).toBeCloseTo(sourceArea, 5)
    expect(() => validator.validate(result)).not.toThrow()
    expect(generator.generate(input)).toEqual(result)
  })

  it('preserves a source hole without convex-hull filling', () => {
    const spline = mergeSplineData(createCircleSpline({ radius: 80 }), createCircleSpline({ radius: 30 }))
    spline.fillRule = 'evenodd'
    const sourceRegion = sourceCompiler.compile(newSplineLayerFromData(spline, { name: 'Donut', x: 0, y: 0 }))
    const generation = generator.generate({
      generationId: 'donut-region-generation',
      sourceOwnerId: 'donut-source',
      sourceRegion,
      fragmentCount: 10,
      seed: 17,
      minimumAreaRatio: 0,
    })

    expect(generation.source.rings.map(ring => ring.role).sort()).toEqual(['hole', 'outer'])
    expect(generation.fragments.reduce((sum, fragment) => sum + fragment.areaPx2, 0))
      .toBeCloseTo(sourceRegion.areaPx2, 5)
    expect(generation.fragments.every(fragment => fragment.colliderParts.length > 0)).toBe(true)
    expect(() => validator.validate(generation)).not.toThrow()
  })
})
