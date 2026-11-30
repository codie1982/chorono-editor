import { useEffect,useRef,useState } from 'react'
import { createRoot } from 'react-dom/client'
import { strandFixture } from '../fixture'
import { newRectLayer } from '@/lib/defaults'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { bindMeshSkin,autoWeightSkin,replaceSkinVertices } from '@/lib/mesh2d/skin2d'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { materializeRenderScene } from '@/lib/render/materializeOverrides'
import { CanvasRenderer } from '@/lib/render/CanvasRenderer'
import { useEditorState } from '@/app/hooks/useEditorState'
import { usePivotPicking } from '@/components/rig2d/usePivotPicking'
import { StrandControls } from '@/components/PropertiesPanel/StrandControls'
import { makeStrandCommand } from '../commands'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { acquireRasterImage } from '@/lib/export/raster/RasterExportEngine'
import type { ChronoScene } from '@/lib/types'

/** Native wind + weighted textured hair proof. No root/bone animation keys are
 * authored in this fixture: all visible bends come from the spring controller.
 * This private acceptance rig does not replace a connected user's document. */
function fixture(){
  const image=document.createElement('canvas');image.width=96;image.height=240;const c=image.getContext('2d')!
  c.fillStyle='#8b4d2a';c.strokeStyle='#352016';c.lineWidth=4;c.beginPath();c.moveTo(18,0);c.lineTo(78,0);c.bezierCurveTo(90,80,68,190,44,234);c.lineTo(39,209);c.lineTo(25,229);c.bezierCurveTo(40,140,10,100,18,0);c.fill();c.stroke()
  c.strokeStyle='#d09a5b';c.lineWidth=3;for(const x of [32,48,64]){c.beginPath();c.moveTo(x,2);c.bezierCurveTo(x+10,90,x+5,150,42,210);c.stroke()}
  const source=strandFixture(),base=newRectLayer(),mesh={...base,id:'hairArt',type:'mesh2d' as const,name:'Textured hair',transform:{...base.transform,x:162,y:40,anchorX:0,anchorY:0},mesh2d:new StructuredGridMesh2DGenerator().generate({width:36,height:90,columns:4,rows:18})}
  const weighted=autoWeightSkin(bindMeshSkin(mesh,[...source.layers,mesh],['head','hairRoot','hairMid','hairEnd']))
  const skin=replaceSkinVertices(weighted,weighted.mesh2d!.skin!.vertices.slice(0,5).map(v=>({...v,influences:[{boneId:'head',weight:1}]})))
  const scene:ChronoScene={...source,composition:{...source.composition,width:360,height:240,durationMs:6000,backgroundColor:'#111827'},assets:[{id:'hair-art',name:'Hair drawing',type:'image',url:image.toDataURL()}],layers:[...source.layers.map(l=>({...l,type:'group' as const})),{...skin,mesh2d:{...skin.mesh2d!,appearance:{schemaVersion:1,kind:'texture',sampling:'linear',textureAssetId:'hair-art'}}}]}
  return {scene,image}
}
function App(){
  const [initial]=useState(fixture),editor=useEditorState(initial.scene),[time,setTime]=useState(0),[image,setImage]=useState<HTMLImageElement|null>(null),[status,setStatus]=useState(''),[wire,setWire]=useState(false),canvas=useRef<HTMLCanvasElement>(null)
  const scene=editor.scene,frame=evaluateSceneFrame(scene,time),owner=scene.layers.find(l=>l.id==='hairRoot')!,assets=new Map(image?[['hair-art',image] as const]:[])
  const picking=usePivotPicking(scene,owner,time,frame,editor.dispatchCommand,editor.isTransactionActive,editor.getDocumentSignal(),false,null,false)
  useEffect(()=>{const img=new Image();img.onload=()=>setImage(img);img.src=initial.image.toDataURL()},[initial])
  useEffect(()=>{if(image)new CanvasRenderer().render(canvas.current!.getContext('2d')!,scene,time,wire?'hairArt':null,assets,{overrides:frame.overrides,renderMode:wire?'editor':'preview',editorOverlays:{meshTriangles:wire}})},[scene,time,image,wire])
  const points=frame.strandPoses?.[0]?.points,posed=materializeRenderScene(scene,frame.overrides).layers.find(l=>l.id==='hairArt')!.mesh2d!.geometry.positions,rest=scene.layers.find(l=>l.id==='hairArt')!.mesh2d!.geometry.positions
  const center=2,maxDrift=posed.reduce((m,v,i)=>Math.max(m,Math.abs(v-rest[i])),0)
  return <main style={{padding:24,fontFamily:'system-ui',color:'#f1f5fa',background:'#0b1220',minHeight:'100vh'}}><h1>Automatic bone wind · textured skin</h1><p>Root pin → spring bones → existing skin → original texture. No hand-keyed hair motion.</p><div style={{display:'flex',gap:24,alignItems:'flex-start'}}><div><canvas ref={canvas} width={360} height={240}/><label>Time (ms)<input aria-label="Strand time" type="number" min={0} max={10000} value={time} onChange={e=>setTime(Number(e.target.value))}/></label>
    <label><input aria-label="Strand mesh overlay" type="checkbox" checked={wire} onChange={e=>setWire(e.target.checked)}/>Mesh</label><div><button onClick={editor.undo}>Undo strand</button><button onClick={editor.redo}>Redo strand</button><button onClick={()=>{const before=scene,next=parseSceneJson(JSON.stringify(scene));editor.dispatchCommand({label:'Roundtrip strand',execute:()=>next,undo:()=>before});setStatus('Portable strand reopened')}}>Portable strand round trip</button></div>
    <button onClick={()=>{const s=owner.strand2d!;editor.dispatchCommand(makeStrandCommand(scene,owner.id,{kind:'configure',patch:{wind:{...s.wind,endMs:1000}}},frame.overrides));setTime(700)}}>Wind pulse ends at 1000 ms</button>
    <button onClick={async()=>{const result=await acquireRasterImage(scene,assets,{format:'png',timeMs:time});try{setStatus(`PNG ${result.value.width} × ${result.value.height}; warnings ${result.value.warnings.length}`)}finally{result.release()}}}>Render strand PNG</button>
    <output aria-label="Strand metrics" style={{display:'block',maxWidth:480,whiteSpace:'pre-wrap'}}>{JSON.stringify({time,issues:frame.strandIssues,root:points?.[0],tip:points?.at(-1),lengths:points?.slice(1).map((p,i)=>Math.hypot(p.x-points[i].x,p.y-points[i].y)),rootVertexDrift:Math.hypot(posed[center*2]-rest[center*2],posed[center*2+1]-rest[center*2+1]),maxVertexDrift:maxDrift,status})}</output></div><aside style={{width:360,padding:16,background:'#111c2c'}}><StrandControls layer={owner} scene={scene} picking={picking}/>{picking.error&&<p role="alert">{picking.error}</p>}</aside></div></main>
}
createRoot(document.getElementById('app')!).render(<App/> )
