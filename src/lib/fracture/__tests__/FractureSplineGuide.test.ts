import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { makeApplyFractureGeometryCmd } from '@/lib/editor/commands-fracture-geometry'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { createPolylineSpline } from '@/lib/spline'
import type { Layer } from '@/lib/types'
import type { FractureSplineGuide } from '@/lib/types/fracture'
import { fractureGeometrySourceInput, isCurrentFractureGeometry, prepareFractureGeometry } from '../FractureGeometryAuthoring'
import { createFractureSplineSizeQuery, normalizeFractureSplineGuide, prepareFractureSplinePolyline } from '../FractureSplineGuide'

const source = createPolylineSpline([{ x: 0, y: 10 }, { x: 100, y: 10 }], false)
const guide: FractureSplineGuide = {
  schemaVersion: 1, layerId: 'crack', contourId: Object.keys(source.contours)[0], mode: 'density',
  startSizePx: 10, endSizePx: 30, influenceWidthPx: 50, reverse: false,
}

describe('Fracture Spline guides', () => {
  it('samples the open authored contour in composition pixels and pins noisy endpoints', () => {
    const world = Matrix2D.translation(50, 200).multiply(Matrix2D.scale(2, .5))
    const straight = prepareFractureSplinePolyline(source, world, guide)
    expect(straight.points).toEqual([{ x: 50, y: 205 }, { x: 250, y: 205 }])
    const settings = { ...guide, noise: { amplitudePx: 10, frequency: 1, seed: 42 } }
    const noisy = prepareFractureSplinePolyline(source, world, settings)
    expect(noisy.points[0]).toEqual(straight.points[0])
    expect(noisy.points.at(-1)).toEqual(straight.points[1])
    expect(noisy.points.slice(1, -1).some(point => point.y !== 205)).toBe(true)
    expect(prepareFractureSplinePolyline(source, world, { ...settings, reverse: true })).toEqual(noisy)
  })

  it('interpolates along arc distance, then fades radially to the background', () => {
    const points = [{ x: 0, y: 0 }, { x: 200, y: 0 }]
    const sample = createFractureSplineSizeQuery(guide, points)
    expect(sample({ x: 20, y: 0 }, 50)).toBe(12)
    expect(sample({ x: 100, y: 25 }, 50)).toBe(42.5)
    expect(sample({ x: 100, y: 50 }, 50)).toBe(50)
    const reverse = createFractureSplineSizeQuery({ ...guide, reverse: true }, points)
    expect(reverse({ x: 20, y: 0 }, 50)).toBe(28)
  })

  it('normalizes inactive Noise and does not reverse a geometric cut', () => {
    expect(normalizeFractureSplineGuide({ ...guide, noise: { amplitudePx: 0, frequency: 1, seed: 42 } })).toEqual(guide)
    expect(normalizeFractureSplineGuide({ ...guide, mode: 'cut', reverse: true }).reverse).toBe(false)
  })

  it('keeps the reachable seed density when a much finer guide misses the source', () => {
    const wall: Layer = { ...newRectLayer(), id: 'wall', size: { width: 120, height: 80 },
      style: { fill: { type: 'solid', color: '#3869ad' } },
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 0, anchorY: 0 },
    }
    const crack: Layer = { ...wall, id: guide.layerId, type: 'spline', spline: source,
      transform: { ...wall.transform, y: 600 },
    }
    const scene = { ...emptyScene(), layers: [wall, crack] }
    const options = { sourceLayerId: wall.id, seed: 42, fragmentCount: 8,
      distribution: { kind: 'variable' as const, schemaVersion: 1 as const, sizing: 'count' as const,
        minSizePx: 5000, maxSizePx: 10000, guides: [] },
    }
    const background = prepareFractureGeometry(scene, options)
    const guided = prepareFractureGeometry(scene, { ...options, splineGuide: { ...guide, startSizePx: 1, endSizePx: 2 } })
    const positions = (result: typeof background) => result.generation.seeds.map(({ x, y }) => [x, y])
    expect(positions(guided)).toEqual(positions(background))
  })

  it('publishes a real zero-width cut, keeps exact area, and rejects a moved guide', () => {
    const wall: Layer = { ...newRectLayer(), id: 'wall', size: { width: 120, height: 80 },
      style: { fill: { type: 'solid', color: '#3869ad' } },
      transform: { x: 10, y: 20, scaleX: 2, scaleY: .5, rotationDeg: 0, anchorX: 0, anchorY: 0 },
    }
    const path = createPolylineSpline([{ x: 130, y: 10 }, { x: 130, y: 80 }], false)
    const crack: Layer = { ...wall, id: guide.layerId, type: 'spline', hidden: true, spline: path,
      transform: { ...wall.transform, x: 0, y: 0, scaleX: 1, scaleY: 1 },
    }
    const scene = { ...emptyScene(), layers: [wall, crack] }
    const options = { sourceLayerId: wall.id, seed: 42, fragmentCount: 8,
      splineGuide: { ...guide, mode: 'cut' as const, contourId: Object.keys(path.contours)[0] },
    }
    const candidate = prepareFractureGeometry(scene, options)
    expect(candidate.generation.algorithm.id).toBe('spline-cut-region')
    expect(candidate.generation.fragments.map(fragment => fragment.areaPx2)).toEqual([4800, 4800])
    expect(prepareFractureGeometry(structuredClone(fractureGeometrySourceInput(scene, options)), options)).toEqual(candidate)
    expect(prepareFractureGeometry(scene, { ...options, seed: 14, fragmentCount: 31,
      splineGuide: { ...options.splineGuide, startSizePx: 50, reverse: true } })).toEqual(candidate)
    const moved = { ...scene, layers: [wall, { ...crack, transform: { ...crack.transform, x: 10 } }] }
    expect(isCurrentFractureGeometry(moved, options, candidate)).toBe(false)
    const command = makeApplyFractureGeometryCmd(candidate, options)
    expect(() => command.execute(moved)).toThrow(/changed/)
    const applied = command.execute(scene)
    expect(applied.timelines).toBe(scene.timelines)
    const reopened = parseSceneJson(JSON.stringify(applied), true)
    expect(reopened.physics?.fractureGenerations?.[0].topologyHash).toBe(candidate.generation.topologyHash)
    expect(command.undo(applied)).toEqual(scene)
  })
})
