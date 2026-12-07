import { describe, expect, it } from 'vitest'
import { newImageLayer, newSplineLayerFromData } from '@/lib/defaults'
import { containsMesh2DPoint, Mesh2DTopologyHasher } from '@/lib/geometry/mesh2d'
import { mergeSplineData } from '@/lib/spline/factory/mergeSplineData'
import { createCircleSpline } from '@/lib/spline/primitives/createCircleSpline'
import type { FracturePoint2D } from '@/lib/types/fracture'
import type { Mesh2DTopology } from '@/lib/types/mesh2d'
import { splitFractureRegionByOpenPath } from '../FractureOpenSplineCut'
import { FractureSourceRegionCompiler } from '../FractureSourceRegionCompiler'

const compiler = new FractureSourceRegionCompiler()
const verticalCut = [{ x: 60, y: -10 }, { x: 60, y: 90 }]
const pieceAreas = (parts: ReturnType<typeof splitFractureRegionByOpenPath>) => parts.map(piece => piece.areaPx2).sort((a, b) => a - b)

describe('zero-width open Spline Cut', () => {
  it('splits a textured 120×80 rectangle at x=60 with no strip removed', () => {
    const source = compiler.compile(newImageLayer('four-tone', 120, 80))
    const before = JSON.stringify(source)
    const parts = splitFractureRegionByOpenPath(source, verticalCut, 'straight')
    expect(pieceAreas(parts)).toEqual([4800, 4800])
    const left = parts.find(part => part.boundsPx.minX === 0)!
    const right = parts.find(part => part.boundsPx.maxX === 120)!
    expect(left.boundsPx.maxX).toBe(60)
    expect(right.boundsPx.minX).toBe(60)
    expect(left.centroidPx).toEqual({ x: 30, y: 40 })
    expect(right.centroidPx).toEqual({ x: 90, y: 40 })
    for (const { geometry } of parts) {
      for (let i = 0; i < geometry.positions.length; i += 2) {
        expect(geometry.uvs[i]).toBeCloseTo(geometry.positions[i] / 120, 10)
        expect(geometry.uvs[i + 1]).toBeCloseTo(geometry.positions[i + 1] / 80, 10)
      }
    }
    expect(splitFractureRegionByOpenPath(source, verticalCut, 'straight')).toEqual(parts)
    expect(JSON.stringify(source)).toBe(before)
  })

  it('follows the full bent sampled line and keeps total area in either direction', () => {
    const source = compiler.compile(newImageLayer('pattern', 120, 80))
    const path = [{ x: -5, y: 40 }, { x: 30, y: 20 }, { x: 90, y: 60 }, { x: 125, y: 40 }]
    const forward = splitFractureRegionByOpenPath(source, path, 'bend')
    const backward = splitFractureRegionByOpenPath(source, [...path].reverse(), 'reverse')
    expect(forward).toHaveLength(2)
    expect(backward).toHaveLength(2)
    expect(pieceAreas(forward)[0]).toBeCloseTo(4800, 8)
    expect(pieceAreas(backward)[0]).toBeCloseTo(4800, 8)
    expect(forward.reduce((sum, part) => sum + part.areaPx2, 0)).toBeCloseTo(9600, 8)
    expect(forward.every(part => path.slice(1, 3).every(point => (
      part.boundaryRings.some(ring => ring.points.some(vertex => vertex.x === point.x && vertex.y === point.y))
    )))).toBe(true)
  })

  it('retains both original UV values on the same position when a cut crosses a UV seam', () => {
    const source = compiler.compile(newImageLayer('seam', 120, 80))
    const original = source.geometry
    const positions = original.topology.triangleIndices.flatMap(vertex => original.positions.slice(2 * vertex, 2 * vertex + 2))
    const base: Omit<Mesh2DTopology, 'topologyHash'> = { schemaVersion: 1,
      vertexIds: Array.from({ length: 6 }, (_, index) => `seam-${index}`), triangleIndices: [0, 1, 2, 3, 4, 5] }
    const geometry = { ...original, positions, uvs: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
      textureWrap: 'repeat' as const, textureReferenceBounds: { x: 0, y: 0, width: 120, height: 80 },
      topology: { ...base, topologyHash: new Mesh2DTopologyHasher().hash(base) } }
    const parts = splitFractureRegionByOpenPath({ ...source, geometry }, verticalCut, 'seam-cut')
    expect(pieceAreas(parts)).toEqual([4800, 4800])
    for (const part of parts) {
      const mesh = part.geometry
      const samples: number[] = []
      for (let i = 0; i < mesh.positions.length; i += 2) {
        if (mesh.positions[i] === 60 && mesh.positions[i + 1] === 40) samples.push(mesh.uvs[i])
      }
      expect(samples).toContain(0)
      expect(samples).toContain(1)
      expect(mesh.textureWrap).toBe('repeat')
      expect(mesh.textureReferenceBounds).toEqual(geometry.textureReferenceBounds)
    }
  })

  it('cuts a pre-existing internal triangulation edge from boundary vertex to boundary vertex', () => {
    const source = compiler.compile(newImageLayer('diagonal', 120, 80))
    const parts = splitFractureRegionByOpenPath(source, [{ x: 0, y: 0 }, { x: 120, y: 80 }], 'diagonal')
    expect(pieceAreas(parts)).toEqual([4800, 4800])
    expect(parts.map(part => part.geometry.topology.triangleIndices.length)).toEqual([3, 3])
  })

  it('leaves the hole empty while separating both sides of a holed region', () => {
    const spline = mergeSplineData(createCircleSpline({ radius: 40 }), createCircleSpline({ radius: 10 }))
    spline.fillRule = 'evenodd'
    const source = compiler.compile(newSplineLayerFromData(spline))
    const parts = splitFractureRegionByOpenPath(source, [{ x: -50, y: 0 }, { x: 50, y: 0 }], 'donut')
    expect(parts).toHaveLength(2)
    expect(parts.every(piece => !containsMesh2DPoint(piece.geometry, 0, 0))).toBe(true)
    expect(parts.some(piece => containsMesh2DPoint(piece.geometry, 0, 25))).toBe(true)
    expect(parts.some(piece => containsMesh2DPoint(piece.geometry, 0, -25))).toBe(true)
    expect(parts.reduce((sum, part) => sum + part.areaPx2, 0)).toBeCloseTo(source.areaPx2, 6)
    expect(pieceAreas(parts)[0]).toBeCloseTo(source.areaPx2 / 2, 6)
    expect(() => splitFractureRegionByOpenPath(source, [{ x: -50, y: 0 }, { x: 0, y: 0 }], 'partial-donut'))
      .toThrow(/does not split/i)
  })

  it('preserves an independently integrated area for a fractional oblique crossing', () => {
    const source = compiler.compile(newImageLayer('oblique', 120, 80))
    const first = { x: -1, y: 10 }, last = { x: 121, y: 90 }
    const leftHitY = 10 + 80 / 122
    const bottomHitX = -1 + 122 * 70 / 80
    const triangularArea = bottomHitX * (80 - leftHitY) / 2
    const parts = splitFractureRegionByOpenPath(source, [first, last], 'oblique')
    expect(pieceAreas(parts)[0]).toBeCloseTo(triangularArea, 8)
    expect(pieceAreas(parts)[1]).toBeCloseTo(9600 - triangularArea, 8)
  })

  it('diagnoses an interior endpoint, a tangent, a source boundary overlap and self-contact', () => {
    const source = compiler.compile(newImageLayer('panel', 120, 80))
    const cut = (...path: FracturePoint2D[]) => splitFractureRegionByOpenPath(source, path, 'diagnostic')
    expect(() => cut({ x: 30, y: 40 }, { x: 90, y: 40 })).toThrow(/open endpoint inside/i)
    expect(() => cut({ x: -10, y: 10 }, { x: 10, y: -10 })).toThrow(/does not split/i)
    expect(() => cut({ x: -10, y: 0 }, { x: 130, y: 0 })).toThrow(/overlaps a source boundary/i)
    expect(() => cut({ x: -10, y: 0 }, { x: 100, y: 90 }, { x: 100, y: -10 }, { x: 20, y: 90 }))
      .toThrow(/self-intersecting/i)
  })
})
