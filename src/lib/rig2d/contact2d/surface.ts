import type { ChronoScene,Layer } from '../../types'
import type { OverrideMap } from '../../evaluator'
import type { Vec2 } from '../../geometry/CoordinateSystem'
import { resolvePlanarLayerWorldMatrix } from '../../geometry/resolveLayerWorldMatrix'
import { supportsPivotLink } from '../frame'
import { assertContactSurface } from './validation'
import { Mesh2DAdjacencyBuilder } from '../../geometry'
const meshEdges=new WeakMap<object,ReadonlySet<string>>()

/** Resolve a support guide on evaluated source geometry, in unprojected
 * composition pixels. Camera projection never participates in physical contact.
 * Caller supplies materialized fixed-topology positions for deforming edges.
 * Singular, path/instance-driven, spatially tilted or degenerate guides fail. */
export function contactSurfaceSegment(scene:ChronoScene,layer:Layer,timeMs:number,overrides:OverrideMap):readonly [Vec2,Vec2] {
  const source=layer.contactSurface2d;if(!source)throw new Error('Receiver has no contact surface.');assertContactSurface(source)
  if(!supportsPivotLink(layer)||layer.pivotLink2d||layer.twoBoneIK2d||layer.footContact2d)throw new Error('Contact supports must be independent planar source layers.')
  if(layer.mesh2d?.deformation)throw new Error('Contact mesh supports require live fixed-topology geometry, not an absolute deformation clip.')
  let a:Vec2,b:Vec2
  if(source.kind==='segment'){a=source.a;b=source.b}
  else {
    const geometry=layer.mesh2d?.geometry
    if(!geometry||geometry.topology.topologyHash!==source.topologyHash)throw new Error('Contact edge topology changed. Rebind the support.')
    let edges=meshEdges.get(geometry.topology)
    if(!edges){edges=new Set(new Mesh2DAdjacencyBuilder().build(geometry.topology).edges.map(e=>e.vertices.join(':')));meshEdges.set(geometry.topology,edges)}
    const indices=source.vertices.map(id=>geometry.topology.vertexIds.indexOf(id)).sort((a,b)=>a-b)
    if(!edges.has(indices.join(':')))throw new Error('Contact vertices do not form a topology edge.')
    const positions=source.vertices.map(id=>{const index=geometry.topology.vertexIds.indexOf(id);if(index<0)throw new Error('Contact edge vertex is missing.');return {x:geometry.positions[index*2],y:geometry.positions[index*2+1]}})
    ;[a,b]=positions
  }
  const byId=new Map(scene.layers.map(l=>[l.id,l])),visited=new Set<string>();let ancestor:Layer|undefined=layer
  while(ancestor){if(visited.has(ancestor.id)||visited.size>=128)throw new Error('Contact support hierarchy is cyclic or too deep.');visited.add(ancestor.id);if(ancestor.depth25d?.tiltXDeg||ancestor.depth25d?.tiltYDeg||ancestor.motionPath||ancestor.followPath||ancestor.pivotLink2d||ancestor.twoBoneIK2d)throw new Error('Contact supports require an independent un-tilted planar hierarchy.');ancestor=ancestor.parentId?byId.get(ancestor.parentId):undefined}
  const matrix=resolvePlanarLayerWorldMatrix(layer,scene,timeMs,overrides)
  if(Math.abs(matrix.determinant())<1e-9)throw new Error('Contact support has a singular transform.')
  const first=matrix.applyToPoint(a),second=matrix.applyToPoint(b)
  if(![first.x,first.y,second.x,second.y].every(Number.isFinite)||Math.hypot(second.x-first.x,second.y-first.y)<1e-6)throw new Error('Contact support segment is nonfinite or degenerate.')
  return [first,second]
}
/** Stable guide point and unit tangent, not a 3D mesh ray or projected pixel. */
export function contactSurfacePoint(segment:readonly [Vec2,Vec2],t:number){
  const [a,b]=segment,dx=b.x-a.x,dy=b.y-a.y,length=Math.hypot(dx,dy)
  return {point:{x:a.x+dx*t,y:a.y+dy*t},tangent:{x:dx/length,y:dy/length}}
}
/** Composition-Y projection intersects the finite authored guide. Rejects
 * vertical guides, off-edge feet and surfaces farther than the explicit snap
 * distance; no nearest-object or screen-space heuristic changes the binding. */
export function contactSurfaceHit(segment:readonly [Vec2,Vec2],sole:Vec2,maxDistancePx:number):number {
  const [a,b]=segment,dx=b.x-a.x
  if(Math.abs(dx)<1e-6)throw new Error('The support is vertical in composition space.')
  const t=(sole.x-a.x)/dx
  if(t<0||t>1)throw new Error('The foot is outside the support segment.')
  if(Math.abs(a.y+(b.y-a.y)*t-sole.y)>maxDistancePx)throw new Error('Support is outside the foot snap distance.')
  return t
}
