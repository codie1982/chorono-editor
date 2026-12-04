'use client'
import { TextControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import { CalculationNumberInput } from '@/components/inputs/CalculationNumberInput'
import { useEffect,useState } from 'react'
import type { ChronoScene,Layer } from '@/lib/types'
import type { Depth25DView } from '@/lib/depth25d/authoringView'
import type { OverrideMap } from '@/lib/evaluator'
import { getLayerValue } from '@/lib/evaluator'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeMeshDepthCommand,makeMeshDepthKeyCommand,type MeshDepthEdit } from '@/lib/mesh2d/spatial25d/commands'
import { MESH_DEPTH_ENVELOPES } from '@/lib/mesh2d/spatial25d/channels'
import { EditIconButton } from './EditIconButton'
import { GeometryEditGlyph } from './GeometryEditGlyph'
import { ModifierActionIcon } from './ModifierActionIcon'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
const control='min-h-8 rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-xs text-slate-100 disabled:opacity-40 focus-visible:outline-sky-300'
/** Native source-Z inspector. Bind/source edits and explicit Timeline keys have
 * separate commands; animated/driven channels cannot be overwritten as static
 * values. Perspective inspection is required even with flat output selected. */
export function MeshSpatialControls({layer,scene,view='flat2d',disabled=false,vertexIds=[],onSelectVertices,dispatch,timelineId,keyTimeMs=0,overrides}:{layer:Layer;scene:ChronoScene;view?:Depth25DView;disabled?:boolean;vertexIds?:readonly string[];onSelectVertices?:(ids:readonly string[])=>void;dispatch:(command:EditorCommand)=>void;timelineId?:string;keyTimeMs?:number;overrides?:OverrideMap}){
  const source=layer.mesh2d?.spatial,[query,setQuery]=useState(''),[local,setLocal]=useState(''),[z,setZ]=useState(0),[envelopes,setEnvelopes]=useState({envelope:1,bendEnvelope:1,twistEnvelope:1}),[error,setError]=useState('')
  const chosen=vertexIds.length?vertexIds:local?[local]:[],available=new Set(source?.vertexIds??[]),selected=source?chosen.filter(id=>available.has(id)):[],selectedSet=new Set(selected),first=source?.vertexIds.indexOf(selected[0]??'')??-1
  useEffect(()=>{setLocal('');setError('')},[layer.id,source?.topologyHash])
  useEffect(()=>{if(!source)return;setZ(first>=0?getLayerValue(overrides??new Map(),layer.id,'mesh2d.spatial.z.'+first,source.z[first]):0);setEnvelopes({envelope:getLayerValue(overrides??new Map(),layer.id,'mesh2d.spatial.envelope',source.envelope),bendEnvelope:getLayerValue(overrides??new Map(),layer.id,'mesh2d.spatial.bendEnvelope',source.bendEnvelope),twistEnvelope:getLayerValue(overrides??new Map(),layer.id,'mesh2d.spatial.twistEnvelope',source.twistEnvelope)})},[source,first,overrides,layer.id])
  const locked=disabled||view!=='perspective'||!scene.composition.depth25d
  const options=source?[...selected,...source.vertexIds.filter(id=>!selectedSet.has(id)&&id.includes(query)).slice(0,128)]:[]
  const run=(edit:MeshDepthEdit,key=false)=>{try{if(locked)throw new Error('Switch to Perspective and stop playback before editing vertex Z.');if(key){if(edit.kind!=='setZ'&&edit.kind!=='envelope')throw new Error('Choose a numeric depth channel.');if(!timelineId)throw new Error('Choose a Timeline before setting depth keys.');dispatch(makeMeshDepthKeyCommand(scene,layer.id,edit,view,timelineId,keyTimeMs))}else dispatch(makeMeshDepthCommand(scene,layer.id,edit,view));setError('')}catch(cause){setError(cause instanceof Error?cause.message:String(cause))}}
  const select=(id:string)=>{setLocal(id);onSelectVertices?.(id?[id]:[])}
  return <details open={!!source} className="space-y-2 rounded border border-slate-700 p-3"><summary className="font-semibold">Vertex depth · 2.5D</summary>
    <p className="text-slate-400">Real vertex Z follows planar skin. Add Bend / Twist from the existing modifier stack; animate the envelopes here. The drawing remains a surface.</p>
    {view!=='perspective'&&<p role="status" className="text-amber-200">Depth is read-only in Flat 2D. Switch the viewport to Perspective.</p>}
    <fieldset disabled={locked} className="space-y-2">
      {!source?<EditIconButton label="Enable vertex Z controls" icon={<GeometryEditGlyph name="depth" />} onClick={()=>run({kind:'bind'})}/>:<>
        <p>{source.z.length} stable vertices · {selected.length} selected · local Z is applied before Bend/Twist.</p>
        <label>Find vertex ID<TextControl aria-label="Find depth vertex" className={control+' w-full'} value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <label>Vertex<SelectControl aria-label="Depth vertex" className={control+' w-full'} value={selected.length===1?selected[0]:''} onChange={e=>select(e.target.value)}><option value="">Select a projected vertex or choose ID</option>{options.map(id=><option key={id} value={id}>{id}</option>)}</SelectControl></label>
        <label className="flex items-center justify-between">Local vertex Z (px)<CalculationNumberInput aria-label="Local vertex Z" className={control+' w-28'} min={-100000} max={100000} value={z} onChange={e=>setZ(Number(e.target.value))} onCalculate={value => setZ(value)}/></label>
        <div className="flex gap-2">
          <EditIconButton label="Apply selected Z" icon={<ModifierActionIcon action="apply" />}
            disabled={!selected.length} onClick={()=>run({kind:'setZ',vertexIds:selected,z})} />
          <EditIconButton label="Set selected Z key" icon={<WelcomeIcon name="key" size={16} />}
            disabled={!selected.length||!timelineId} onClick={()=>run({kind:'setZ',vertexIds:selected,z},true)} />
        </div>
        {MESH_DEPTH_ENVELOPES.map(field=><div key={field} className="space-y-1">
          <label className="flex items-center justify-between">{field}<CalculationNumberInput aria-label={'Mesh depth '+field} className={control+' w-24'} min={field==='envelope'?0:-1} max={1} step={.05} value={envelopes[field]} onChange={e=>setEnvelopes({...envelopes,[field]:Number(e.target.value)})} onCalculate={value => setEnvelopes({...envelopes,[field]:value})}/></label>
          <div className="flex gap-2">
            <EditIconButton label={`Apply ${field}`} icon={<ModifierActionIcon action="apply" />} onClick={()=>run({kind:'envelope',field,value:envelopes[field]})} />
            <EditIconButton label={`Key ${field}`} icon={<WelcomeIcon name="key" size={16} />} disabled={!timelineId} onClick={()=>run({kind:'envelope',field,value:envelopes[field]},true)} />
          </div>
        </div>)}
        <p className="text-slate-400">{timelineId?`Timeline ${scene.timelines.find(t=>t.id===timelineId)?.id??timelineId} · local ${Math.round(keyTimeMs)} ms`:'Select a Timeline to add keys.'} Clear keys/drivers before removing the binding.</p>
        <EditIconButton label="Clear vertex Z binding" icon={<ModifierActionIcon action="remove" />} onClick={()=>run({kind:'clear'})} />
      </>}
    </fieldset>{error&&<p role="alert" className="text-amber-200">{error}</p>}
    <p className="text-slate-400">UV texture / solid fill; screen-space effects, masks, clip playback and spatial foot/collider adapters are separate capabilities.</p>
  </details>
}
