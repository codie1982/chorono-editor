import { describe, expect, it } from 'vitest'
import { PolyEdgeRoutes } from './edgeSelection'
import { primitiveMeshSnapshot, type MeshSnapshot } from './meshSnapshot'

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
  })
})
