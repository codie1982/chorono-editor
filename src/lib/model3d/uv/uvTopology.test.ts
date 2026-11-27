import { describe, expect, it } from 'vitest'
import { primitiveMeshSnapshot } from '../modeling/poly/meshSnapshot'
import { newPrimitive } from '../modeling/poly/primitiveSource'
import { primitiveUvProjectionFaces, primitiveUvSource } from './primitiveUvChannels'
import { patchUvEdges, type ModelUvChannel, type UvPoint } from './modelUvChannels'
import { buildUvTopology, uvComponentFaces, uvCornerPointId, uvCutCorners, type UvMeshFace } from './uvTopology'
import { uvEdgeLoop, uvShortestEdgePath } from './uvEdgeSelection'

const uv: readonly UvPoint[] = [[0, 0], [1, 0], [1, 1], [0, 1]]
const mesh: readonly UvMeshFace[] = [[0, 1, 2], [0, 2, 3]].map((indices, face) => ({
  id: `f${face}`,
  corners: indices.map((vertex, corner) => ({
    id: `c${face * 3 + corner}`, vertexId: `v${vertex}`, position: [uv[vertex][0], uv[vertex][1], 0],
  })),
}))
const channel: ModelUvChannel = { id: 'uv_test', name: 'UV0', set: 0, points: Object.fromEntries(uv.map((point, i) => [`p${i}`, point])) }
const diagonal = 'v0_v2'

/** Build the read model used by the atlas from this indexed quad's channel. */
function topology(source: ModelUvChannel) {
  return buildUvTopology(mesh, source, corner => uvCornerPointId(source, corner))
}

describe('UV component topology', () => {
  it('lifts points, edges and islands to stable face scopes', () => {
    const graph = topology(channel)
    expect(graph.islands.size).toBe(1)
    expect(Array.from(uvComponentFaces(graph, 'point', ['p1']))).toEqual(['f0'])
    expect(Array.from(uvComponentFaces(graph, 'edge', [diagonal]))).toEqual(['f0', 'f1'])
    expect(Array.from(uvComponentFaces(graph, 'island', ['i0']))).toEqual(['f0', 'f1'])
  })

  it('keeps Mark and Clear independent from Cut, which splits corner ownership', () => {
    const marked = patchUvEdges(channel, 'mark', [diagonal])
    expect(topology(marked).islands.size).toBe(1)
    expect(marked.points).toBe(channel.points)
    const skew = uvCutCorners(topology(marked), [diagonal])
    expect(skew).toEqual({ c3: [0, 0], c4: [1, 1] })
    const cut = { ...patchUvEdges(marked, 'cut', [diagonal]), corners: skew, points: { ...marked.points, ...skew } }
    const clear = patchUvEdges(cut, 'clear', [diagonal])
    const graph = topology(clear)
    expect(graph.islands.size).toBe(2)
    expect(graph.seams.size).toBe(0)
    expect(graph.cuts.has(diagonal)).toBe(true)
    expect(graph.points.get('p0')).toEqual(['f0'])
    expect(graph.points.get('c3')).toEqual(['f1'])
    expect(uvCutCorners(graph, [diagonal])).toEqual({})
  })

  it('diagnoses boundary and nonmanifold cuts before changing corner samples', () => {
    expect(() => uvCutCorners(topology(channel), ['v0_v1'])).toThrow('two faces')
    const extra = { ...mesh[1], id: 'f2' }
    const joined = buildUvTopology([...mesh, extra], channel, corner => uvCornerPointId(channel, corner))
    expect(() => uvCutCorners(joined, [diagonal])).toThrow('two faces')
  })

  it('grows a real cylinder loop and finds a bounded shortest edge path', () => {
    const cylinder = newPrimitive('cylinder', 'cylinderA')
    const mesh = primitiveMeshSnapshot(cylinder.geometry)
    const [source] = primitiveUvSource(cylinder, mesh).channels
    const graph = buildUvTopology(primitiveUvProjectionFaces(mesh), source, corner => uvCornerPointId(source, corner))
    expect(uvEdgeLoop(graph, 'v0_v2')).toHaveLength(24)
    const path = uvShortestEdgePath(topology(channel), 'v0_v1', 'v2_v3')
    expect(path[0]).toBe('v0_v1')
    expect(path.at(-1)).toBe('v2_v3')
    expect(path).toHaveLength(3)
  })
})
