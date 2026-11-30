import { promoteSpatialScene } from '../../depth25d/promoteSpatialScene'
import { prepareSetKey } from '../../timeline/authoring/setKey'
import { drivenChannelReason } from '../../timeline/authoring/keyableChannels'
import { meshDepthConstraints } from './channels'
import type { ChronoScene } from '../../types'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { assertLayerAncestors } from '../../scene/hierarchy/assertLayerAncestors'
import { assertDepth25DEditView,type Depth25DView } from '../../depth25d/authoringView'
import { assertSceneSpatialMeshes,MAX_VERTEX_DEPTH_PX,MAX_SPATIAL_MESH_VERTICES } from './validation'
export type MeshDepthValueEdit=Extract<MeshDepthEdit,{kind:'setZ'|'envelope'}>
export type MeshDepthEdit={kind:'bind'}|{kind:'setZ';vertexIds:readonly string[];z:number}|{kind:'envelope';field:'envelope'|'bendEnvelope'|'twistEnvelope';value:number}|{kind:'clear'}
/** One source/Undo operation over stable vertex IDs. Only Perspective inspection
 * with a v2 camera may assign Z/envelopes. Output-enabled is independent from
 * that inspection choice. XY/UV/connectivity and existing skin are borrowed and
 * unchanged; source array CAS prevents stale point edits from overwriting work. */
export function makeMeshDepthCommand(scene:ChronoScene,id:string,edit:MeshDepthEdit,view:Depth25DView):EditorCommand{
  const layer=scene.layers.find(l=>l.id===id),mesh=layer?.mesh2d
  if(!layer||layer.type!=='mesh2d'||!mesh||layer.instanceOf||layer.locked||layer.hidden||layer.frozen)throw new Error('Select an unlocked independent Mesh2D.')
  assertLayerAncestors(scene,layer)
  if(view!=='perspective')throw new Error('Switch the viewport to Perspective before editing vertex Z.')
  if(!scene.composition.depth25d)throw new Error('Configure a Perspective camera before assigning vertex Z.')
  if(edit.kind==='setZ'||edit.kind==='envelope')for(const path of Array.from(depthValues(layer,edit).keys())){
    const target='layers.'+id+'.'+path,track=scene.timelines.flatMap(t=>t.tracks).find(t=>t.target===target)
    const reason=drivenChannelReason(scene,layer,path,track);if(reason||track)throw new Error(reason??'This depth channel is animated. Use Set key at playhead.')
  }
  if(edit.kind==='clear'&&(scene.timelines.some(t=>t.tracks.some(k=>k.target.startsWith('layers.'+id+'.mesh2d.spatial.')))||Object.keys(layer.propertyExpressions?.fields??{}).some(k=>k.startsWith('mesh2d.spatial.'))||Object.keys(layer.paramBindings??{}).some(k=>k.startsWith('mesh2d.spatial.'))||Object.keys(layer.inputExpressions?.fields??{}).some(k=>k.startsWith('mesh2d.spatial.'))||scene.bindings.some(b=>b.target.type==='layerProperty'&&b.target.layerId===id&&b.target.property?.startsWith('mesh2d.spatial.'))||scene.parameterWires?.some(w=>w.target.layerId===id&&w.target.propertyPath?.startsWith('mesh2d.spatial.'))))throw new Error('Remove vertex Z keys/drivers before clearing its binding.')
  let spatial=mesh.spatial
  if(edit.kind==='bind'){
    const ids=mesh.geometry.topology.vertexIds
    if(ids.length>MAX_SPATIAL_MESH_VERTICES)throw new Error('Vertex Z supports at most 65536 vertices.')
    if(spatial)throw new Error('Vertex Z is already bound. Clear it explicitly before rebinding.')
    spatial={version:1,topologyHash:mesh.geometry.topology.topologyHash,vertexIds:[...ids],z:ids.map(()=>0),envelope:1,bendEnvelope:1,twistEnvelope:1}
  }else if(edit.kind==='clear')spatial=undefined
  else{
    if(!spatial)throw new Error('Enable vertex Z controls first.')
    if(edit.kind==='envelope')spatial={...spatial,[edit.field]:edit.value}
    else{
      if(!Number.isFinite(edit.z)||Math.abs(edit.z)>MAX_VERTEX_DEPTH_PX||!edit.vertexIds.length||new Set(edit.vertexIds).size!==edit.vertexIds.length)throw new Error('Choose stable vertices and a finite Z within ±100000 px.')
      const selected=new Set(edit.vertexIds)
      const available=new Set(spatial.vertexIds)
      if(edit.vertexIds.some(key=>!available.has(key)))throw new Error('Vertex depth target no longer exists.')
      spatial={...spatial,z:spatial.z.map((z,i)=>selected.has(spatial!.vertexIds[i])?edit.z:z)}
    }
  }
  const layers=scene.layers.map(l=>l.id===id?{...l,mesh2d:{...mesh,spatial}}:l),next=promoteSpatialScene({...scene,layers})
  assertSceneSpatialMeshes(next);assertDepth25DEditView(scene,next,view)
  return {label:'Edit mesh vertex Z',execute:current=>{if(current.layers!==scene.layers||current.composition!==scene.composition)throw new Error('Mesh changed. Select the depth vertices again.');return {...current,layers,composition:next.composition}},undo:current=>({...current,layers:scene.layers,composition:scene.composition})}
}

/** Prepare explicit selected depth keys through the existing Timeline ownership,
 * typed-value and exact-time identity helper. timeMs is TIMELINE-local ms.
 * At most 4096 simultaneous vertex keys; global envelopes avoid dense key sets. */
export function makeMeshDepthKeyCommand(scene:ChronoScene,id:string,edit:MeshDepthValueEdit,view:Depth25DView,timelineId:string,timeMs:number):EditorCommand{
  if(view!=='perspective')throw new Error('Switch to Perspective before keying vertex Z.')
  const layer=scene.layers.find(l=>l.id===id);if(!layer)throw new Error('Select a depth mesh.')
  const values=depthValues(layer,edit)
  if(values.size>4096)throw new Error('Key at most 4096 depth vertices together; use a spatial envelope for the complete mesh.')
  const authoredValues=new Map(Array.from(values,([path,value])=>['layers.'+id+'.'+path,value]))
  const plan=prepareSetKey(scene,{timelineId,layerIds:[id],timeMs,keyset:'selected',selectedTargets:new Set(authoredValues.keys()),authoredValues})
  if(!plan.command||plan.diagnostics.length)throw new Error(plan.diagnostics.map(d=>d.reason).join('; ')||'Depth channels cannot be keyed.')
  assertDepth25DEditView(scene,plan.command.execute(scene),view)
  return plan.command
}
/** Validate only existing numeric channels; stable-ID lookup is linear even
 * when the user selects every source vertex. No source/track is mutated. */
function depthValues(layer:import('../../types').Layer,edit:MeshDepthValueEdit):Map<string,number>{
  const s=layer.mesh2d?.spatial;if(!s)throw new Error('Enable vertex Z controls first.')
  const values=new Map<string,number>()
  if(edit.kind==='envelope')values.set('mesh2d.spatial.'+edit.field,edit.value)
  else{
    if(!edit.vertexIds.length||new Set(edit.vertexIds).size!==edit.vertexIds.length)throw new Error('Select unique stable depth vertices.')
    const indices=new Map(s.vertexIds.map((key,i)=>[key,i]))
    for(const key of edit.vertexIds){const i=indices.get(key);if(i===undefined)throw new Error('Depth vertex no longer exists.');values.set('mesh2d.spatial.z.'+i,edit.z)}
  }
  values.forEach((value,path)=>{const bounds=meshDepthConstraints(layer,path);if(!bounds||!Number.isFinite(value)||value<bounds.min||value>bounds.max)throw new Error('Depth value is outside its finite source bounds.')})
  return values
}
