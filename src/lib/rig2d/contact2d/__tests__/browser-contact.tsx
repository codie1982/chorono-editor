import { checkSurfaceCoverage } from '@/lib/animation/surfaceInk2d/browser-coverage'
import { useEffect,useRef,useState } from 'react'
import { createRoot } from 'react-dom/client'
import { contactFixture } from './contactFixture'
import { useEditorState } from '@/app/hooks/useEditorState'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { CanvasRenderer } from '@/lib/render/CanvasRenderer'
import { usePivotPicking } from '@/components/rig2d/usePivotPicking'
import { FootContactControls } from '@/components/PropertiesPanel/FootContactControls'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { acquireRasterImage } from '@/lib/export/raster/RasterExportEngine'
import type { ChronoScene } from '@/lib/types'

/** Private real-component contact acceptance. The native renderer and editor
 * Undo are used directly; source animations move the support and free target.
 * This is a scoped rig test, not a completed storyboard character. */
function App(){
  const [initial]=useState<ChronoScene>(()=>{const source=contactFixture();return {...source,composition:{...source.composition,width:360,height:240,durationMs:2000,backgroundColor:'#0b1220'},layers:source.layers.map(l=>({...l,type:l.id==='hip'?'group' as const:l.type,twoBoneIK2d:l.id==='upper'?{...l.twoBoneIK2d!,tip:{x:0,y:Math.hypot(20,50)}}:l.twoBoneIK2d,transform:l.id==='foot'?{...l.transform,y:l.transform.y-10,anchorY:10}:l.id==='lower'?{...l.transform,rotationDeg:-Math.atan2(20,50)*180/Math.PI}:l.transform,size:{width:l.id==='floor'?280:l.id==='foot'?28:10,height:l.id==='floor'?20:l.id==='foot'?10:l.id==='lower'?Math.hypot(20,50):50},style:{fill:{type:'solid' as const,color:l.id==='floor'?'#64748b':l.id==='foot'?'#fb923c':'#84c1ff',opacity:100}}})),timelines:[{id:'walk',durationMs:2000,autoplay:false,loop:false,tracks:[{target:'layers.floor.transform.x',keyframes:[{id:'sx0',timeMs:0,value:0,easing:{type:'linear'}},{id:'sx1',timeMs:2000,value:40,easing:{type:'linear'}}]},{target:'layers.foot.transform.x',keyframes:[{id:'fx0',timeMs:0,value:100,easing:{type:'linear'}},{id:'fx1',timeMs:2000,value:200,easing:{type:'linear'}}]}]}]}})
  const editor=useEditorState(initial),[time,setTime]=useState(100),[selected,setSelected]=useState('foot'),[status,setStatus]=useState(''),[coverageImage,setCoverageImage]=useState(''),canvas=useRef<HTMLCanvasElement>(null)
  const scene=editor.scene,frame=evaluateSceneFrame(scene,time),owner=scene.layers.find(l=>l.id===selected)!
  const picking=usePivotPicking(scene,owner,time,frame,editor.dispatchCommand,editor.isTransactionActive,editor.getDocumentSignal(),false,null,false)
  useEffect(()=>{new CanvasRenderer().render(canvas.current!.getContext('2d')!,scene,time,null,new Map(),{overrides:frame.overrides,renderMode:'preview'})},[scene,time])
  const diagnostic=frame.ikDiagnostics.get('upper')
  return <main style={{background:'#0b1220',color:'#f1f5fa',fontFamily:'system-ui',minHeight:'100vh',padding:24}}>
    <h1>Foot contact · moving support</h1><p>The support moves right. During a planted stance the foot follows its captured receiver coordinate.</p>
    <div style={{display:'flex',gap:24,alignItems:'flex-start'}}><div><canvas ref={canvas} width={360} height={240}/><div><label>Time (ms)<input aria-label="Contact time" type="number" min={0} max={2000} value={time} onChange={e=>setTime(Number(e.target.value))}/></label><button onClick={editor.undo}>Undo contact</button><button onClick={editor.redo}>Redo contact</button></div>
    <button onClick={()=>{const before=editor.getScene(),next=parseSceneJson(JSON.stringify(before));editor.dispatchCommand({label:'Round trip contacts',execute:()=>next,undo:()=>before});setStatus('Portable contact source reopened')}}>Portable round trip</button>
    <button onClick={async()=>{const result=await acquireRasterImage(scene,new Map(),{format:'png',timeMs:time});try{setStatus('PNG '+result.value.width+' × '+result.value.height+'; warnings '+result.value.warnings.length)}finally{result.release()}}}>Render contact PNG</button>
    <button onClick={()=>{try{const proof=checkSurfaceCoverage();setCoverageImage(proof.image);setStatus(`Coverage: ${proof.checks} pixel invariants passed`)}catch(error){setStatus(String(error))}}}>Check coverage pixels</button>{coverageImage&&<img src={coverageImage} alt="Coverage pixel acceptance"/>}
    <output aria-label="Foot contact metrics" style={{display:'block',maxWidth:480,whiteSpace:'pre-wrap'}}>{JSON.stringify({time,contacts:frame.footContacts,issues:frame.contactIssues,reach:diagnostic?.status,error:diagnostic&&diagnostic.status!=='inactive'?diagnostic.composition.distance:undefined,undo:editor.canUndo,status})}</output>
    </div><aside style={{width:360,background:'#111c2c',padding:16}}><label>Inspect<select aria-label="Contact layer" value={selected} onChange={e=>setSelected(e.target.value)}>{scene.layers.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label><FootContactControls key={owner.id} layer={owner} scene={scene} picking={picking}/>{picking.error&&<p role="alert">{picking.error}</p>}</aside></div>
  </main>
}
createRoot(document.getElementById('app')!).render(<App/> )
