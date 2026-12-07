import { describe, expect, it } from 'vitest'
import { PolyEdgeRoutes } from './edgeSelection'
import { convertPolySelection } from './editSelection'
import { primitiveMeshSnapshot, type MeshSnapshot } from './meshSnapshot'
import { meshConnectivity } from './meshConnectivity'
import { defaultPolySoftSelection, polySoftWeights, transformPolyOffsets, weightedPolyOffsets } from './polySoftSelection'
import { topologyFingerprint } from '../stack/contracts'

const edge = (mesh: MeshSnapshot, a: string, b: string) => mesh.edges.find(item => item.vertices.includes(a) && item.vertices.includes(b))!.id

describe('modeling selection interactions', () => {
  it('resolves opposite quad sides as Ring and same-axis continuation at a regular vertex as Loop', () => {
    const plane = primitiveMeshSnapshot({ kind: 'plane', width: 2, depth: 1 })
    const a = edge(plane, 'v0', 'v3'), b = edge(plane, 'v1', 'v2')
    const planeRoutes = new PolyEdgeRoutes(plane)
    expect(planeRoutes.path(a, b)).toEqual({ kind: 'ring', ids: [a, b] })
    expect(planeRoutes.path(a, edge(plane, 'v0', 'v1'))).toBeUndefined()

    const sphere = primitiveMeshSnapshot({ kind: 'sphere', radius: 1 })
    const c = edge(sphere, 'v25', 'v26'), d = edge(sphere, 'v26', 'v27')
    expect(new PolyEdgeRoutes(sphere).path(c, d)).toEqual({ kind: 'loop', ids: [c, d] })
  })

  it('rejects equally short routes between opposite sides of a closed ring', () => {
    const box = primitiveMeshSnapshot({ kind: 'box', width: 1, height: 1, depth: 1 })
    expect(new PolyEdgeRoutes(box).path(edge(box, 'v0', 'v1'), edge(box, 'v6', 'v7'))).toBeUndefined()
    const sphere = primitiveMeshSnapshot({ kind: 'sphere', radius: 1, segments: { radial: 6 } })
    const c = edge(sphere, 'v7', 'v8'), d = edge(sphere, 'v8', 'v9')
    expect(new PolyEdgeRoutes(sphere).path(c, d)).toEqual({ kind: 'loop', ids: [c, d] })
  })

  it('converts a Face boundary to four edges and their distinct endpoints, rejecting a stale topology', () => {
    const mesh = primitiveMeshSnapshot({ kind: 'plane', width: 2, depth: 1 })
    const initial = { mode: 'polygon' as const, objectId: 'plane', ids: [mesh.faces[0].id], sourceFingerprint: topologyFingerprint(mesh) }
    const edges = convertPolySelection(mesh, initial, 'edge')
    expect(edges).toEqual(['e0', 'e1', 'e2', 'e3'])
    expect(convertPolySelection(mesh, { ...initial, mode: 'edge', ids: edges }, 'vertex')).toEqual(['v0', 'v1', 'v2', 'v3'])
    expect(convertPolySelection(mesh, { ...initial, sourceFingerprint: 'stale' }, 'edge')).toEqual([])
  })

  it('uses the shared quartic curve and XYZ distance while excluding a nearby disconnected island', () => {
    const plane = primitiveMeshSnapshot({ kind: 'plane', width: 2, depth: 1 })
    const vertices = plane.vertices.map(vertex => vertex.id === 'v3' ? { ...vertex, position: { ...vertex.position, y: 1 } } : vertex)
    const islands = meshConnectivity([...vertices, ...vertices.map(vertex => ({ ...vertex, id: `island:${vertex.id}`, position: { ...vertex.position, y: vertex.position.y + .1 } }))], [
      ...plane.faces, ...plane.faces.map(face => ({ ...face, id: `island:${face.id}`, outerHalfEdgeId: `island:${face.outerHalfEdgeId}`,
        corners: face.corners.map(corner => ({ ...corner, halfEdgeId: `island:${corner.halfEdgeId}`, vertexId: `island:${corner.vertexId}` })) })),
    ])
    const weights = polySoftWeights(islands, ['v0'], { ...defaultPolySoftSelection, enabled: true, falloff: 2 })!
    expect(weights.get('v0')).toBe(1)
    expect(weights.get('v3')).toBeCloseTo(.25, 12)
    expect(weights.has('v1')).toBe(false)
    expect(weights.has('island:v0')).toBe(false)
    expect(weightedPolyOffsets(['v0'], weights, { x: 4, y: 0, z: 0 }).offsets[1].x).toBeCloseTo(1, 12)
  })

  it('blends local rotation and scale around the hard selection pivot without changing source', () => {
    const mesh = primitiveMeshSnapshot({ kind: 'plane', width: 2, depth: 1 })
    const origin = { x: 0, y: 0, z: 0 }, weights = new Map([['v1', .5]]), coordinate = mesh.vertices[1].position
    const rotate = transformPolyOffsets(mesh, [], weights, 'rotate', origin, { x: 0, y: 1, z: 0 }, 90)
    expect(rotate.ids).toEqual(['v1'])
    expect(rotate.offsets[0].x).toBeCloseTo(-.75, 12)
    expect(rotate.offsets[0].z).toBeCloseTo(-.25, 12)
    expect(transformPolyOffsets(mesh, [], weights, 'scale', origin, { x: 1, y: 0, z: 0 }, 2).offsets).toEqual([{ x: .5, y: 0, z: 0 }])
    expect(mesh.vertices[1].position).toEqual(coordinate)
  })
})
