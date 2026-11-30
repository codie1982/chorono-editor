import { Mesh2DAdjacencyBuilder } from '@/lib/geometry/mesh2d/Mesh2DAdjacencyBuilder'
import { meshEdgeKey } from '@/lib/geometry/mesh2d/selection/MeshFaceTopology'
import { useMemo } from 'react'
import type { PointerEvent } from 'react'
import type { ChronoScene,Layer } from '@/lib/types'
import type { OverrideMap } from '@/lib/evaluator'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { materializeRenderScene } from '@/lib/render/materializeOverrides'
import { spatialFrame } from '@/lib/render/depth25d/SpatialFrameAdapter'
import { hasSpatialMesh } from '@/lib/mesh2d/spatial25d/validation'
import { projectSpatialVertices } from '@/lib/mesh2d/spatial25d/projection'
import { MeshFaceTopology } from '@/lib/geometry/mesh2d/selection/MeshFaceTopology'
import type { MeshSelectionSummary } from './meshEditSelection'

/** Perspective-only projected source-ID selection. X-ray controls deliberately
 * expose folded/back vertices; near-hidden points are omitted. Body picking
 * separately uses the real nearest XYZ triangle. This hook owns no source,
 * drag transaction or native resources and never applies a 2D affine to XYZ. */
export function useSpatialMeshVertices(options:{active:boolean;scene:ChronoScene;layer:Layer|null;timeMs:number;overrides?:OverrideMap;zoom:number;selection?:MeshSelectionSummary|null;onSelectionChange?:(summary:MeshSelectionSummary|null)=>void}){
  const active=options.active&&!!options.layer?.mesh2d&&!options.layer.instanceOf&&!options.layer.locked&&!options.layer.frozen&&!options.layer.hidden&&hasSpatialMesh(options.layer)
  const geometry=useMemo(()=>{
    if(!active||!options.layer)return null
    const values=options.overrides??evaluateSceneFrame(options.scene,options.timeMs).overrides,posed=materializeRenderScene(options.scene,values),layer=posed.layers.find(l=>l.id===options.layer!.id),frame=spatialFrame(posed,values,options.timeMs)
    if(!layer?.mesh2d||!frame)return null
    const cells=new MeshFaceTopology(layer.mesh2d.geometry,layer.mesh2d.source),edges=new Mesh2DAdjacencyBuilder().build(layer.mesh2d.geometry.topology).edges.filter(e=>!cells.hiddenDiagonals.has(meshEdgeKey(...e.vertices)))
    return {points:projectSpatialVertices(frame,layer),mesh:layer.mesh2d,faces:cells.faces,edges}
  },[active,options.scene,options.layer,options.timeMs,options.overrides])
  const selection=options.selection
  const ids=geometry&&selection&&selection.layerId===options.layer?.id&&selection.mode==='point'&&selection.topologyHash===geometry.mesh.geometry.topology.topologyHash?selection.ids??[]:[]
  const select=(chosen:readonly string[])=>{if(!geometry||!options.layer)return;options.onSelectionChange?.({layerId:options.layer.id,mode:'point',ids:chosen,topologyHash:geometry.mesh.geometry.topology.topologyHash,modifierId:null,selected:chosen.length,vertices:geometry.points.length,edges:geometry.edges.length,faces:geometry.faces.length,quads:geometry.faces.filter(f=>f.kind==='quad').length})}
  const pointerDown=(x:number,y:number,event:PointerEvent):boolean=>{
    if(!active||!geometry)return false
    event.preventDefault();event.stopPropagation()
    let best=-1,distance=(8/options.zoom)**2,depth=Infinity
    geometry.points.forEach((p,i)=>{if(!p)return;const d=(p.x-x)**2+(p.y-y)**2;if(d<distance||d===distance&&p.z<depth){best=i;distance=d;depth=p.z}})
    if(best<0){select([]);return true}
    const id=geometry.mesh.geometry.topology.vertexIds[best],toggle=event.shiftKey||event.ctrlKey||event.metaKey
    select(toggle?ids.includes(id)?ids.filter(key=>key!==id):[...ids,id]:[id]);return true
  }
  return {active:active&&!!geometry,points:geometry?.points??[],vertexIds:geometry?.mesh.geometry.topology.vertexIds??[],edges:geometry?.edges??[],ids,pointerDown,clear:()=>select([]),selectAll:()=>select(geometry?.mesh.geometry.topology.vertexIds??[])}
}
