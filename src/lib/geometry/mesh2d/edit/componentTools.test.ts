import { describe,expect,it } from 'vitest'
import { Mesh2DTopologyHasher } from '../Mesh2DTopologyHasher'
import { StructuredGridMesh2DGenerator } from '../StructuredGridMesh2DGenerator'
import { MeshFaceTopology } from '../selection/MeshFaceTopology'
import { editMeshTopology, type MeshToolKind } from './topologyEdit'
import { componentKinds } from './componentTools'
import type { Mesh2DGeometry } from '../../../types/mesh2d'

/** Author a deterministic strip of 100 px quads, increasing in row order. */
function grid(columns=1,rows=1) {
  return new StructuredGridMesh2DGenerator().generate({width:columns*100,height:rows*100,columns,rows}).geometry
}
/** Pick an edge by endpoints using current stable IDs. */
function edge(g: Mesh2DGeometry,a:number,b:number) {
  return JSON.stringify([g.topology.vertexIds[a], g.topology.vertexIds[b]])
}
const faces = (g:Mesh2DGeometry) => new MeshFaceTopology(g).faces
const border = (g:Mesh2DGeometry,v:number[]) => v.map((a,i) => {
  const b = v[(i+1)%v.length]
  return edge(g,Math.min(a,b),Math.max(a,b))
})
/** Work in local pixels with one independent authored seed per edit. */
function run(g: Mesh2DGeometry,kind:MeshToolKind,ids:string[],distance=10) {
  return editMeshTopology(g,{kind,ids,topologyHash:g.topology.topologyHash,vertexId:'cut-'+kind,segments:2,slide:20,distance}).geometry
}
/** Independent pixel area from every renderer triangle. */
function area({positions:p,topology:{triangleIndices:t}}: Mesh2DGeometry) {
  let result = 0
  for(let i=0;i<t.length;i+=3) {
    const a=t[i]*2,b=t[i+1]*2,c=t[i+2]*2
    const twice=(p[b]-p[a])*(p[c+1]-p[a+1])-(p[b+1]-p[a+1])*(p[c]-p[a])
    expect(twice).toBeGreaterThan(1e-8)
    result+=twice/2
  }
  return result
}
describe('logical mesh component construction',() => {
  it.each(componentKinds)('rejects empty or stale %s picks',kind=>{
    const g=grid()
    expect(()=>run(g,kind,[])).toThrow()
    expect(()=>run(g,kind,['missing'])).toThrow()
  })
  it('divides one interior edge or traverses the whole two-quad strip',()=>{
    const g=grid(2),ids=[edge(g,1,4)]
    const divided=run(g,'divideEdge',ids)
    expect(divided.topology.vertexIds.length).toBe(8)
    expect(area(divided)).toBeCloseTo(20000)
    const cut=run(g,'loopCut',ids)
    expect(faces(cut)).toHaveLength(6)
    expect(cut.topology.vertexIds.length).toBe(12)
    expect(area(cut)).toBeCloseTo(20000)
  })
  it('slides along a rail or inserts a chamfer strip with matching UV',()=>{
    const g=grid(2),ids=[edge(g,1,4)]
    const slid=run(g,'slideEdge',ids)
    expect(Math.abs(slid.positions[2]-100)).toBeCloseTo(20)
    expect(slid.uvs[2]).toBeCloseTo(slid.positions[2]/200)
    const chamfer=run(g,'chamferEdge',ids)
    expect(faces(chamfer)).toHaveLength(3)
    expect(area(chamfer)).toBeCloseTo(20000)
    expect(()=>run(g,'chamferEdge',ids,101)).toThrow()
    expect(g.positions[2]).toBe(100)
  })
  it('extrudes without depth or changes to old corner positions',()=>{
    const g=grid()
    const strip=run(g,'extrudeEdge',[edge(g,0,1)])
    expect(area(strip)).toBeCloseTo(11000)
    expect(strip.positions.slice(0,8)).toEqual(g.positions)
    const loop=run(g,'extrudeBorder',border(g,[0,1,3,2]))
    expect(area(loop)).toBeCloseTo(14400)
    expect(area(run(g,'extrudeFace',[faces(g)[0].id]))).toBeCloseTo(14400)
    const inset=run(g,'insetFace',[faces(g)[0].id])
    expect(faces(inset)).toHaveLength(5)
    expect(area(inset)).toBeCloseTo(10000)
    expect(inset.uvs[8]).toBeCloseTo(inset.positions[8]/100)
    expect(()=>run(g,'insetFace',[faces(g)[0].id],60)).toThrow()
  })
  it('reconnects facing edges between two separated islands',()=>{
    const g=grid(3),pieces=run(g,'deleteFace',[faces(g)[1].id])
    expect(area(pieces)).toBeCloseTo(20000)
    expect(area(run(pieces,'bridgeEdges',[edge(pieces,1,5),edge(pieces,2,6)]))).toBeCloseTo(30000)
  })
  it('bridges a complete hole to its single nested island',()=>{
    const g=grid(3,3), frame=run(g,'deleteFace',[faces(g)[4].id])
    const source=frame.topology
    const next={ ...source,vertexIds:[...source.vertexIds,'a','b','c','d'],
      triangleIndices:[...source.triangleIndices,16,17,18,16,18,19],
      quadIndices:[...source.quadIndices!,16,17,18,19] }
    const nested = { ...frame, positions:[...frame.positions,125,125,175,125,175,175,125,175],
      uvs:[...frame.uvs,0,0,1,0,1,1,0,1],topology:{...next,topologyHash:new Mesh2DTopologyHasher().hash(next)} }
    const ids=[...border(nested,[5,6,10,9]),...border(nested,[16,17,18,19])]
    expect(area(nested)).toBeCloseTo(82500)
    expect(area(run(nested,'bridgeBorders',ids))).toBeCloseTo(90000)
  })
  it('flips a quad diagonal, triangulates, then dissolves the common edge',()=>{
    const g=grid(), ids=[faces(g)[0].id]
    const flipped=run(g,'flipFace',ids)
    expect(flipped.topology.triangleIndices).not.toEqual(g.topology.triangleIndices)
    expect(area(flipped)).toBeCloseTo(10000)
    const tris=run(g,'triangulateFace',ids)
    const [a,,c]=faces(g)[0].vertices
    const merged=run(tris,'removeEdge',[edge(tris,Math.min(a,c),Math.max(a,c))])
    expect(faces(merged).map(f=>f.kind)).toEqual(['quad'])
    expect(area(merged)).toBeCloseTo(10000)
    expect(faces(run(g,'subdivideFace',ids))).toHaveLength(4)
    expect(area(run(g,'collapseEdge',[edge(g,0,1)]))).toBeCloseTo(5000)
  })
  it('copies only shared corners and maps the isolated face without UV bleed',()=>{
    const g=grid(2),ids=[faces(g)[0].id]
    const detached=run(g,'detachFace',ids)
    expect(detached.topology.vertexIds.length).toBe(8)
    expect(detached.uvs.slice(0,12)).toEqual(g.uvs)
    const mapped=run(g,'mapFaceUV',ids)
    expect(mapped.uvs[2]).toBe(.5)
    expect(mapped.uvs[12]).toBe(1)
    expect(area(mapped)).toBeCloseTo(20000)
  })
})
