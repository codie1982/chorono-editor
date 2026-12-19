import { describe, expect, it } from 'vitest'
import { Matrix2D } from '../../Matrix2D'
import { Mesh2DTopologyHasher } from '../Mesh2DTopologyHasher'
import { Mesh2DTopologyValidator } from '../Mesh2DTopologyValidator'
import { StructuredGridMesh2DGenerator } from '../StructuredGridMesh2DGenerator'
import { MeshComponentSelection } from '../selection/MeshComponentSelection'
import { editMeshTopology } from './topologyEdit'
import type { Mesh2DGeometry } from '../../../types/mesh2d'

/** Two 200 px quads touch at x=200. The two vertex pairs there deliberately
 * hold different U values, representing separate UV islands in the v1 format. */
function seamQuads(): Mesh2DGeometry {
  const topology = {
    schemaVersion: 1 as const,
    vertexIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
    triangleIndices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7],
    quadIndices: [0, 1, 2, 3, 4, 5, 6, 7],
  }
  return {
    positions: [0, 0, 200, 0, 200, 200, 0, 200, 200, 0, 400, 0, 400, 200, 200, 200],
    uvs: [0, 0, .25, 0, .25, 1, 0, 1, .75, 0, 1, 0, 1, 1, .75, 1],
    topology: { ...topology, topologyHash: new Mesh2DTopologyHasher().hash(topology) },
  }
}

/** Find the two horizontal edges by geometry, independently of render order. */
function horizontalEdges(geometry: Mesh2DGeometry) {
  const selection = new MeshComponentSelection(geometry, Matrix2D.identity())
  const xy = geometry.positions
  return selection.edges.filter(({ a, b }) => xy[2 * a + 1] === xy[2 * b + 1]).map(edge => edge.id)
}

describe('Quad editing source data', () => {
  it.each(['topLeftToBottomRight', 'topRightToBottomLeft'] as const)(
    'selects two opposite boundaries across the %s renderer diagonal', diagonal => {
      const { geometry } = new StructuredGridMesh2DGenerator().generate({ width: 400, height: 200, columns: 1, rows: 1, diagonal })
      const selection = new MeshComponentSelection(geometry, Matrix2D.identity())
      expect(selection.faces.map(face => face.kind)).toEqual(['quad'])
      expect(selection.edges).toHaveLength(4)
      expect(horizontalEdges(geometry)).toHaveLength(2)
      expect(selection.vertices('edge', horizontalEdges(geometry))).toEqual(geometry.topology.vertexIds)
      const split = editMeshTopology(geometry, {
        kind: 'splitEdge', topologyHash: geometry.topology.topologyHash, ids: [horizontalEdges(geometry)[0]], vertexId: 'quarter', t: .25,
      })
      expect(split.geometry.positions.slice(-2)).toEqual([100, 0])
      expect(split.geometry.uvs.slice(-2)).toEqual([.25, 0])
      expect(geometry.topology.vertexIds).toHaveLength(4)
    },
  )

  it('keeps point IDs separate across the whole seam and rejects a lossy merge on either end', () => {
    const geometry = seamQuads(), before = structuredClone(geometry)
    expect(new Mesh2DTopologyValidator().validate(geometry)).toMatchObject({ valid: true, vertexCount: 8, triangleCount: 4 })
    const selection = new MeshComponentSelection(geometry, Matrix2D.identity())
    expect(selection.edges).toHaveLength(8)
    expect(horizontalEdges(geometry)).toHaveLength(4)
    for (const ids of [['b', 'e'], ['c', 'h']]) {
      expect(() => editMeshTopology(geometry, {
        kind: 'targetWeld', ids, topologyHash: geometry.topology.topologyHash,
      })).toThrow(/different UVs/)
    }
    expect(geometry).toEqual(before)
  })
})

/** Sum positive triangle areas independently of the logical face grouping. */
function areaOf({topology, positions: p}: Mesh2DGeometry) {
  let sum = 0
  for (let i=0; i<topology.triangleIndices.length; i+=3) {
    const [a,b,c] = topology.triangleIndices.slice(i,i+3).map(index => 2*index)
    const area = ((p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a]))/2
    expect(area).toBeGreaterThan(0)
    sum += area
  }
  return sum
}

/** Editable fixture with no texture transforms. */
function grid(rows = 1, columns = 1) {
  return new StructuredGridMesh2DGenerator().generate({ width: 400, height: 200, columns, rows })
}

describe('Connect Edges', () => {
  it.each([1,3,32])('inserts exactly %i internal edges independently of pick order', segments => {
    const {geometry} = grid()
    const ids = horizontalEdges(geometry)
    const edit = {kind:'connectEdges' as const, topologyHash:geometry.topology.topologyHash, ids, segments, vertexId:'test'}
    const result = editMeshTopology(geometry, edit)
    const {geometry: after, changes} = result
    expect(editMeshTopology(geometry, {...edit, ids:[...ids].reverse()}).geometry).toEqual(after)
    const model = new MeshComponentSelection(after, Matrix2D.identity())
    expect(changes.joinedEdges).toHaveLength(segments)
    expect(after.topology.vertexIds).toHaveLength(4+2*segments)
    expect(model.faces.filter(face => face.kind === 'quad')).toHaveLength(segments+1)
    expect(model.points.length-model.edges.length+model.faces.length).toBe(1)
    expect(areaOf(after)).toBeCloseTo(80000, 7)
    for (const edge of ids) expect(changes.replacements.edges.get(edge)).toHaveLength(segments+1)
    expect(Array.from(changes.replacements.faces.values())[0]).toHaveLength(segments+1)
    if (segments===3) {
      expect(changes.addedVertices).toHaveLength(6)
      const cuts = model.edges.filter(edge => changes.joinedEdges.includes(edge.id)).sort((a,b)=>model.points[a.a].x-model.points[b.a].x)
      expect(cuts.map(edge=>model.points[edge.a].x)).toEqual([100,200,300])
      expect(cuts.map(edge=>model.points[edge.b].x)).toEqual([100,200,300])
      expect(cuts.map(edge=>after.uvs[2*edge.a])).toEqual([.25,.5,.75])
      expect(cuts.map(edge=>after.uvs[2*edge.b])).toEqual([.25,.5,.75])
    }
  })

  it('scales spacing around the center then slides through the free margin, with reversed picks',()=>{
    const { geometry } = grid()
    const edit = { kind:'connectEdges' as const, ids:horizontalEdges(geometry), topologyHash:geometry.topology.topologyHash,
      vertexId:'cut', segments:3, pinch:50, slide:50 }
    const result = editMeshTopology(geometry, edit)
    expect(result.geometry.positions.slice(8,14)).toEqual([225,0,275,0,325,0])
    expect(result.geometry).toEqual(editMeshTopology(geometry,{...edit,ids:[...edit.ids].reverse()}).geometry)
    expect(areaOf(result.geometry)).toBe(80000)
  })

  it('splits intervening and neighboring faces once per edge without a T-junction',()=>{
    const {geometry} = grid(3), ids = horizontalEdges(geometry)
    const edit = {kind:'connectEdges' as const, topologyHash:geometry.topology.topologyHash, segments:2, vertexId:'test'}
    const all = editMeshTopology(geometry, {...edit, ids:[ids[0],ids.at(-1)!]})
    expect(all.changes.addedVertices).toHaveLength(8)
    expect(all.changes.joinedEdges).toHaveLength(6)
    expect(all.geometry).toEqual(editMeshTopology(geometry, {...edit,ids}).geometry)
    const partial = editMeshTopology(geometry, {...edit, ids:ids.slice(1,3)})
    expect(partial.changes.addedVertices).toHaveLength(4)
    expect(partial.changes.joinedEdges).toHaveLength(2)
    expect(areaOf(partial.geometry)).toBeCloseTo(80000,6)
    const model = new MeshComponentSelection(partial.geometry,Matrix2D.identity())
    expect(model.boundaries()).toHaveLength(1)
    expect(model.points.length-model.edges.length+model.faces.length).toBe(1)
  })

  it('rejects adjacent edges, unsupported spread, invalid counts and split UV seams',()=>{
    const {geometry} = grid(), ids = horizontalEdges(geometry), edit = {
      kind:'connectEdges' as const, topologyHash:geometry.topology.topologyHash, ids, vertexId:'test'}
    const adjacent = new MeshComponentSelection(geometry, Matrix2D.identity()).edges.find(edge=>!ids.includes(edge.id))!
    expect(()=>editMeshTopology(geometry,{...edit,ids:[ids[0],adjacent.id]})).toThrow(/Adjacent/)
    expect(()=>editMeshTopology(geometry,{...edit,segments:4,pinch:-90})).toThrow(/spread/)
    for(const segments of [0,33,1.5,Infinity]) expect(()=>editMeshTopology(geometry,{...edit,segments})).toThrow(/Segments/)
    const seam = seamQuads()
    expect(()=>editMeshTopology(seam,{...edit,topologyHash:seam.topology.topologyHash,ids:horizontalEdges(seam).slice(0,2)})).toThrow(/UV seam/)
  })
})

describe('Vertex connections',()=>{
  const {geometry} = grid(1,2)
  const model = new MeshComponentSelection(geometry,Matrix2D.identity())
  const source = {topologyHash:geometry.topology.topologyHash,vertexId:'added'}
  const face = model.faces[0]
  const ids = face.vertices.map(index => geometry.topology.vertexIds[index])
  it('adds an interior vertex with barycentric UVs and keeps the area',()=>{
    const edit = {...source,kind:'addVertex' as const,ids:[face.id],x:100,y:50}
    const added = editMeshTopology(geometry,edit)
    expect(added.geometry.uvs.slice(-2)).toEqual([.25,.25])
    expect(added.changes.replacements.faces.get(face.id)).toHaveLength(4)
    expect(areaOf(added.geometry)).toBe(80000)
    expect(()=>editMeshTopology(geometry,{...edit,x:201})).toThrow(/inside/)
    expect(()=>editMeshTopology(geometry,{...edit,x:0})).toThrow(/inside/)
  })
  it('connects opposite corners, rejects duplication and collapses an adjacent edge to the midpoint',()=>{
    const edit = {...source,kind:'connectVertices' as const,ids:[ids[0],ids[2]]}
    const result = editMeshTopology(geometry,edit)
    expect(result.changes.joinedEdges).toHaveLength(1)
    expect(result.changes.replacements.faces.get(face.id)).toHaveLength(2)
    expect(areaOf(result.geometry)).toBe(80000)
    expect(()=>editMeshTopology(geometry,{...edit,ids:ids.slice(0,2)})).toThrow(/edge/)
    const collapse = editMeshTopology(geometry,{...source,kind:'collapseVertices',ids:[ids[0],ids[3]]})
    expect(collapse.geometry.positions.slice(0,2)).toEqual([0,100])
    expect(collapse.geometry.uvs.slice(0,2)).toEqual([0,.5])
    expect(collapse.changes.replacements.vertices.get(ids[3])).toEqual([ids[0]])
    expect(()=>editMeshTopology(geometry,{...edit,kind:'collapseVertices'})).toThrow(/edge/)
  })
  it('breaks one shared face without moving it, or removes the star without filling the gap',()=>{
    const detached = editMeshTopology(geometry,{...source,kind:'breakVertices',ids})
    expect(detached.changes.addedVertices).toHaveLength(2)
    expect(detached.changes.replacements.faces.get(face.id)).toHaveLength(1)
    expect(areaOf(detached.geometry)).toBe(80000)
    expect(()=>editMeshTopology(geometry,{...source,kind:'breakVertices',ids:[ids[0]]})).toThrow(/all vertices/)
    const removed = editMeshTopology(geometry,{...source,kind:'deleteVertex',ids:[ids[0]]})
    expect(areaOf(removed.geometry)).toBe(40000)
    expect(removed.changes.removedFaces).toEqual([face.id])
    expect(()=>editMeshTopology(geometry,{...source,kind:'deleteVertex',ids:[ids[1]]})).toThrow(/all faces/)
  })
})
