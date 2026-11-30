import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import type { ChronoScene, Layer } from '@/lib/types'
import type { AssetElementMap } from '@/lib/renderer'
import { CanvasRenderer } from '@/lib/render/CanvasRenderer'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { bindMeshSkin } from '@/lib/mesh2d/skin2d'
import { autoWeightSkin, replaceSkinVertices, withMeshSkin } from '@/lib/mesh2d/skin2d'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { makePivotCommand } from '@/lib/rig2d/commands'
import { MeshSkinPanel } from '../MeshSkinPanel'
import { SkinWeightOverlay } from '../SkinWeightOverlay'
import type { SkinPaintSettings } from '../SkinPaintSettings'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { resolveLayerWorldBounds } from '@/lib/geometry/resolveLayerWorldBounds'
import { materializeRenderScene } from '@/lib/render/materializeOverrides'

/** Production-component fixture with a textured flower and a three-control rig.
 * Builds a private document only; never loads/replaces a connected editor. */
function fixture(): { scene: ChronoScene; image: HTMLCanvasElement } {
  const image = document.createElement('canvas'); image.width = 100; image.height = 300
  const ctx = image.getContext('2d')!
  ctx.strokeStyle = '#14532d'; ctx.lineWidth = 14; ctx.lineCap = 'round'
  ctx.beginPath(); ctx.moveTo(50, 290); ctx.lineTo(50, 35); ctx.stroke()
  ctx.strokeStyle = '#4ade80'; ctx.lineWidth = 7; ctx.stroke()
  ctx.fillStyle = '#16a34a'
  for (const [x,y,r] of [[32,210,-.6],[68,140,.6]]) { ctx.save(); ctx.translate(x,y); ctx.rotate(r); ctx.beginPath(); ctx.ellipse(0,0,24,9,0,0,Math.PI*2); ctx.fill(); ctx.restore() }
  ctx.fillStyle = '#fb923c'; ctx.strokeStyle = '#7c2d12'; ctx.lineWidth = 2
  for (let i=0;i<8;i++) { const angle=i*Math.PI/4; ctx.beginPath(); ctx.ellipse(50+Math.cos(angle)*21,33+Math.sin(angle)*21,15,10,angle,0,Math.PI*2); ctx.fill(); ctx.stroke() }
  ctx.fillStyle = '#fde047'; ctx.beginPath(); ctx.arc(50,33,14,0,Math.PI*2);ctx.fill();ctx.stroke()
  const bone = (id: string,y:number):Layer => ({ ...newRectLayer(),id,name:id,type:'group',
    transform:{x:300,y,anchorX:0,anchorY:0,rotationDeg:0,scaleX:1,scaleY:1} })
  const mesh:Layer={...newRectLayer(),id:'flower',name:'Weighted flower',type:'mesh2d',
    transform:{x:250,y:80,anchorX:0,anchorY:0,rotationDeg:0,scaleX:1,scaleY:1},
    mesh2d:new StructuredGridMesh2DGenerator().generate({width:100,height:300,columns:6,rows:24})}
  let scene:ChronoScene={...emptyScene(),composition:{...emptyScene().composition,width:640,height:460,backgroundColor:'#111827'},
    assets:[{id:'flower-art',name:'Flower texture',type:'image',url:image.toDataURL()}],layers:[bone('Root',380),bone('Middle',270),bone('Tip',170),mesh]}
  scene=makePivotCommand(scene,'Middle',{kind:'link',driverId:'Root'}).execute(scene)
  scene=makePivotCommand(scene,'Tip',{kind:'link',driverId:'Middle'}).execute(scene)
  let bound=bindMeshSkin(mesh,scene.layers,['Root','Middle','Tip'])
  bound=withMeshSkin(bound,{...bound.mesh2d!.skin!,bones:bound.mesh2d!.skin!.bones.map(b=>({...b,tip:{x:0,y:-100}}))})
  bound=autoWeightSkin(bound)
  bound=replaceSkinVertices(bound,bound.mesh2d!.skin!.vertices.filter(v=>v.vertexId.startsWith('grid:24:')).map(v=>({...v,influences:[{boneId:'Root',weight:1}]})))
  bound={...bound,mesh2d:{...bound.mesh2d!,appearance:{schemaVersion:1,kind:'texture',sampling:'linear',textureAssetId:'flower-art'}}}
  scene={...scene,layers:scene.layers.map(l=>l.id===mesh.id?bound:l),timelines:[{id:'sway',durationMs:4000,loop:true,autoplay:false,tracks:
    ['Root','Middle','Tip'].map((id,j)=>({target:`layers.${id}.transform.rotationDeg`,keyframes:[0,1000,2000,3000,4000].map((t,i)=>({id:`${id}-${i}`,timeMs:t,value:[0,18,-14,10,0][i]*(1+j*.3),easing:{type:'easeInOut' as const}}))}))}]}
  return {scene,image}
}

function App() {
  const [initial]=useState(fixture),[scene,setScene]=useState(initial.scene),[time,setTime]=useState(0),[paint,setPaint]=useState<SkinPaintSettings|null>(null)
  const [warning,setWarning]=useState(''),[wire,setWire]=useState(false)
  const [image,setImage]=useState<HTMLImageElement|null>(null)
  const [metrics,setMetrics]=useState('')
  const canvas=useRef<HTMLCanvasElement>(null),live=useRef(scene),history=useRef<Array<{command:EditorCommand;before:ChronoScene}>>([])
  live.current=scene
  const frame=evaluateSceneFrame(scene,time),mesh=scene.layers.find(l=>l.id==='flower')!
  useEffect(()=>{const decoded=new Image();decoded.onload=()=>setImage(decoded);decoded.src=initial.image.toDataURL()},[initial])
  useEffect(()=>{
    if(!image)return
    const assets:AssetElementMap=new Map([['flower-art',image]])
    new CanvasRenderer().render(canvas.current!.getContext('2d')!,scene,time,null,assets,{overrides:frame.overrides,renderMode:wire?'editor':'preview',editorOverlays:{meshTriangles:wire}})
    const projected=materializeRenderScene(scene,frame.overrides),pose=projected.layers.find(l=>l.id==='flower')!
    const bounds=resolveLayerWorldBounds(mesh,scene,time,frame.overrides)
    const positions=pose.mesh2d!.geometry.positions,rest=mesh.mesh2d!.geometry.positions,root=24*7+3
    setMetrics(`Root drift: ${Math.hypot(positions[root*2]-rest[root*2],positions[root*2+1]-rest[root*2+1]).toFixed(5)} px · ${rest.length/2} vertices · bounds ${bounds?.width.toFixed(1)} × ${bounds?.height.toFixed(1)}`)
  },[scene,time,wire,image])
  const dispatch=(command:EditorCommand)=>{const before=live.current;history.current.push({command,before});setScene(command.execute(before))}
  return <main style={{padding:24,fontFamily:'system-ui',color:'#e5e7eb',background:'#0b1220',minHeight:'100vh'}}>
    <h1 style={{fontSize:24}}>Weighted Mesh2D · native skin acceptance</h1>
    <p>Three linked bones bend a single textured surface. Source topology and UV stay fixed.</p>
    <div style={{display:'flex',flexWrap:'wrap',gap:24,alignItems:'flex-start'}}>
      <div><div style={{position:'relative',width:640,height:460}}>
        <canvas ref={canvas} width={640} height={460} />
        {paint?.active&&<SkinWeightOverlay scene={scene} timeMs={time} overrides={frame.overrides} zoom={1} width={640} height={460}
          settings={paint} getScene={()=>live.current} dispatch={dispatch} warning={setWarning}/>}
      </div><label>Time (ms) <input aria-label="Time" type="range" min="0" max="4000" step="100" value={time} onChange={e=>setTime(+e.target.value)}/>{time}</label>
        <label style={{marginLeft:12}}><input type="checkbox" checked={wire} onChange={e=>setWire(e.target.checked)}/>Mesh</label>
        <button onClick={()=>{const last=history.current.pop();if(last)setScene(last.command.undo(live.current))}}>Undo</button>
        <button onClick={()=>{setPaint(null);setTime(1000)}}>Peak pose</button>
        <button onClick={()=>{setPaint(null);setTime(2000)}}>Opposite pose</button>
        <button onClick={()=>{setPaint(null);setTime(4000)}}>Loop end</button>
        <button onClick={()=>{setScene(JSON.parse(JSON.stringify(live.current)));setPaint(null)}}>Portable round trip</button>
        <p><output aria-label="Undo transactions">{history.current.length}</output> undo transactions</p>
        <p><output aria-label="Skin frame measurements">{metrics}</output></p>
        <p role="alert">{warning}</p>
      </div>
      <aside style={{width:330,flexShrink:0,padding:16,background:'#111827',border:'1px solid #374151',borderRadius:8}}>
        <MeshSkinPanel key={mesh.id} layer={mesh} scene={scene} timeMs={time} vertexIds={mesh.mesh2d!.geometry.topology.vertexIds.slice(0,7)}
          dispatch={dispatch} getScene={()=>live.current} paint={paint} onPaint={setPaint} overrides={frame.overrides}/>
      </aside>
    </div>
  </main>
}
createRoot(document.getElementById('app')!).render(<App/> )
