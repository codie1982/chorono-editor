import { describe, expect, it } from 'vitest'
import { meshBorderEdges, primitiveMeshSnapshot } from './meshSnapshot'
import { primitiveFaceCount, primitiveSegmentControls } from './primitiveSegments'
import type { PrimitiveGeometry } from './primitiveSource'
import { topologyFingerprint } from '../stack/contracts'
import { meshFaceAreaVector, triangulateMesh } from './meshTriangulation'

const samples: { geometry: PrimitiveGeometry; faces: number; vertices: number; boundary: number }[] = [
  { geometry: { kind: 'box', width: 2, height: 3, depth: 4, segments: { x: 2, y: 3, z: 4 } }, faces: 52, vertices: 54, boundary: 0 },
  { geometry: { kind: 'plane', width: 2, depth: 4, segments: { x: 2, z: 4 } }, faces: 8, vertices: 15, boundary: 12 },
  { geometry: { kind: 'sphere', radius: .5, segments: { radial: 12, latitude: 5 } }, faces: 60, vertices: 50, boundary: 0 },
  { geometry: { kind: 'cylinder', height: 3, radius: .5, segments: { radial: 12, height: 3 } }, faces: 38, vertices: 48, boundary: 0 },
  { geometry: { kind: 'cone', height: 3, radius: .5, segments: { radial: 12, height: 3 } }, faces: 37, vertices: 37, boundary: 0 },
]

describe('primitive segment counts', () => {
  it.each(samples)('generates a welded outward manifold for $geometry.kind', ({ geometry, faces, vertices, boundary }) => {
    const mesh = primitiveMeshSnapshot(geometry)
    expect(mesh.generatorVersion).toBe(2)
    expect(primitiveFaceCount(geometry)).toBe(faces)
    expect(mesh.faces).toHaveLength(faces)
    expect(mesh.vertices).toHaveLength(vertices)
    expect(meshBorderEdges(mesh)).toHaveLength(boundary)
    expect(mesh.vertices.length - mesh.edges.length + mesh.faces.length).toBe(boundary ? 1 : 2)
    const points = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
    for (const face of mesh.faces) {
      const outline = face.corners.map(corner => points.get(corner.vertexId)!)
      const n = meshFaceAreaVector(outline)
      expect(Math.hypot(n.x, n.y, n.z)).toBeGreaterThan(0)
      const p = outline.reduce((sum, corner) => ({ x: sum.x + corner.x, y: sum.y + corner.y, z: sum.z + corner.z }), { x: 0, y: 0, z: 0 })
      expect(geometry.kind === 'plane' ? n.y : n.x * p.x + n.y * p.y + n.z * p.z).toBeGreaterThan(0)
    }
    expect(triangulateMesh(mesh)).toHaveLength(mesh.faces.reduce((total, face) => total + face.corners.length - 2, 0))
  })

  it('preserves legacy corner records when counts are absent or re-entered at their defaults', () => {
    for (const { geometry } of samples) {
      const { segments, ...legacy } = geometry
      const fields = primitiveSegmentControls(legacy)
      const explicit = { ...legacy, segments: Object.fromEntries(fields.map(field => [field.axis, field.initial])) }
      expect(primitiveMeshSnapshot(explicit)).toEqual(primitiveMeshSnapshot(legacy))
      expect(topologyFingerprint(primitiveMeshSnapshot(geometry))).not.toBe(topologyFingerprint(primitiveMeshSnapshot(legacy)))
    }
  })

  it('uses a continuous planar UV chart and a single radial wrap', () => {
    const box = primitiveMeshSnapshot(samples[0].geometry)
    expect(box.faces[0].corners[1].uv).toEqual(box.faces[1].corners[0].uv)
    expect(box.faces[1].corners[1].uv).toEqual([2, 0])
    const sphere = primitiveMeshSnapshot(samples[2].geometry)
    const first = sphere.faces[0].corners[2], last = sphere.faces[11].corners[1]
    expect(first.vertexId).toBe(last.vertexId)
    expect(first.uv).toEqual([1, .8])
    expect(last.uv).toEqual([0, .8])
  })

  it('bounds axes and combined face work before mesh allocation', () => {
    const plane = { kind: 'plane' as const, width: 1, depth: 1, segments: { x: 128 } }
    const maxZ = primitiveSegmentControls(plane).find(field => field.axis === 'z')?.max
    expect(maxZ).toBe(32)
    expect(() => primitiveMeshSnapshot({ ...plane, segments: { x: 128, z: 33 } })).toThrow(/mesh budget/)
    expect(() => primitiveMeshSnapshot({ ...plane, segments: { x: 1.5 } })).toThrow(/segment count/)
    expect(() => primitiveMeshSnapshot({ ...plane, segments: { y: 1 } })).toThrow(/segment count/)
    expect(() => primitiveMeshSnapshot({ kind: 'sphere', radius: 1, segments: { radial: 2 } })).toThrow(/segment count/)
  })
})
