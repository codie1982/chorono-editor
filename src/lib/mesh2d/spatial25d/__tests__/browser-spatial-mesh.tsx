import { useEffect,useMemo,useState } from 'react'
import { createRoot } from 'react-dom/client'
import SceneCanvas from '@/components/SceneCanvas'
import { useEditorState } from '@/app/hooks/useEditorState'
import { useSnapSettings } from '@/app/hooks/useSnapSettings'
import { spatialMeshFixture } from '../fixture'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { materializeRenderScene } from '@/lib/render/materializeOverrides'
import { spatialFrame } from '@/lib/render/depth25d/SpatialFrameAdapter'
import { projectSpatialVertices } from '../projection'
import { GeometryEditPanelProps } from '@/components/editorGeometry/GeometryEditPanel'
import { MeshSpatialControls } from '@/components/editorGeometry/MeshSpatialControls'
import ModifierStackPanel from '@/components/editorGeometry/ModifierStackPanel'
import { MeshSelectionSummary } from '@/components/canvas/mesh2d/meshEditSelection'
import { depth25DInspectionScene } from '@/lib/depth25d/authoringView'
import { canvasRenderer } from '@/lib/render/CanvasRenderer'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { acquireRasterImage } from '@/lib/export/raster/RasterExportEngine'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { resolveLayerWorldBounds } from '@/lib/geometry/resolveLayerWorldBounds'
import { makeMeshDepthCommand } from '../commands'
import type { AssetElementMap } from '@/lib/renderer'
import type { ChronoScene,Layer } from '@/lib/types'

/** Private native editor fixture: textured flower, genuine XYZ mesh, actual
 * SceneCanvas selection/view controls and native modifier/Timeline/Undo paths.
 * No connected user document is loaded or replaced. */
function fixture(){
  const art=document.createElement('canvas');art.width=120;art.height=140;const c=art.getContext('2d')!
  c.strokeStyle='#14532d';c.lineWidth=9;c.lineCap='round';c.beginPath();c.moveTo(60,137);c.lineTo(60,31);c.stroke();c.strokeStyle='#4ade80';c.lineWidth=4;c.stroke()
  c.fillStyle='#16a34a';for(const [x,y,r] of [[44,91,-.6],[74,63,.6]]){c.save();c.translate(x,y);c.rotate(r);c.beginPath();c.ellipse(0,0,20,7,0,0,Math.PI*2);c.fill();c.restore()}
  c.fillStyle='#fb923c';c.strokeStyle='#7c2d12';c.lineWidth=2
  for(let i=0;i<8;i++){const a=i*Math.PI/4;c.beginPath();c.ellipse(60+Math.cos(a)*20,25+Math.sin(a)*20,14,8,a,0,Math.PI*2);c.fill();c.stroke()}
  c.fillStyle='#fde047';c.beginPath();c.arc(60,25,12,0,Math.PI*2);c.fill();c.stroke()
  const base=spatialMeshFixture(),mesh=base.layers.find(l=>l.id==='surface')!,geometry=new StructuredGridMesh2DGenerator().generate({width:120,height:140,columns:12,rows:14})
  const source:ChronoScene={...base,composition:{...base.composition,backgroundColor:'#111c2c'},assets:[{id:'flower-art',name:'Flower drawing',type:'image',url:art.toDataURL()}],layers:base.layers.map(l=>l.id===mesh.id?{...mesh,name:'Textured depth flower',transform:{...mesh.transform,x:140,y:60},mesh2d:{...geometry,appearance:{schemaVersion:1,kind:'texture',sampling:'linear',textureAssetId:'flower-art'}}}:l)}
  return {scene:makeMeshDepthCommand(source,'surface',{kind:'bind'},'perspective').execute(source),art}
}
/** Interior identity samples compare the actual old Canvas UV path against
 * the new GPU path at Z=0. No screenshot approximation or browser state writes. */
function pixelProof(scene:ChronoScene,assets:AssetElementMap):number{
  const clean={...scene,layers:scene.layers.map(l=>l.mesh2d?{...l,modifierStack:undefined,mesh2d:{...l.mesh2d,spatialOperations:undefined,spatial:{...l.mesh2d.spatial!,z:l.mesh2d.spatial!.z.map(()=>0),envelope:0}}}:l),timelines:[]}
  const render=(s:ChronoScene)=>{const canvas=document.createElement('canvas');canvas.width=400;canvas.height=300;canvasRenderer.render(canvas.getContext('2d')!,s,0,null,assets,{renderMode:'preview',background:'transparent'});return canvas.getContext('2d')!}
  const flat=render(depth25DInspectionScene(clean,'flat2d')),spatial=render(clean)
  let checks=0
  for(const [x,y] of [[200,85],[200,150],[183,150],[145,65],[200,190],[260,200]]){
    const a=flat.getImageData(x,y,1,1).data,b=spatial.getImageData(x,y,1,1).data
    for(let k=0;k<4;k++){if(Math.abs(a[k]-b[k])>2)throw new Error(`Identity UV pixel mismatch at ${x},${y} channel ${k}: ${a[k]} vs ${b[k]}`);checks++}
  }
  return checks
}
/** Compare independently known texels from a repeated asymmetric image in
 * actual flat and spatial renders. The Z=0 fixture keeps expected screen
 * coordinates independent of the projection implementation. */
async function tiledPixelProof(scene: ChronoScene) {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 4
  const brush = tile.getContext('2d')!
  brush.fillStyle = '#ef0000'; brush.fillRect(0, 0, 2, 4)
  brush.fillStyle = '#008c00'; brush.fillRect(2, 0, 2, 4)
  const image = new Image()
  image.src = tile.toDataURL()
  await image.decode()
  const assets: AssetElementMap = new Map([['flower-art', image]])

  const render = (repeat: boolean, flat: boolean) => {
    const testScene: ChronoScene = { ...scene, timelines: [], layers: scene.layers.map(layer => {
      if (!layer.mesh2d?.spatial) return layer
      const { geometry, spatial, appearance } = layer.mesh2d
      if (!appearance) throw new Error('Missing test mesh appearance')
      const uvs = geometry.uvs.map((value, index) => index % 2 === 0 ? value - .5 : value)
      return { ...layer, modifierStack: undefined, mesh2d: {
        ...layer.mesh2d, spatialOperations: undefined,
        geometry: { ...geometry, uvs, textureWrap: repeat ? 'repeat' : undefined },
        spatial: { ...spatial, z: spatial.z.map(() => 0), envelope: 0 },
        appearance: { ...appearance, sampling: 'nearest' },
      } }
    }) }
    const canvas = document.createElement('canvas')
    canvas.width = 400; canvas.height = 300
    const ctx = canvas.getContext('2d')!
    canvasRenderer.render(ctx, flat ? depth25DInspectionScene(testScene, 'flat2d') : testScene,
      0, null, assets, { renderMode: 'preview', background: 'transparent' })
    return ctx
  }

  for (const flat of [true, false]) {
    const tiled = render(true, flat)
    // Source U at X=173 is -.225 → .775 (green). X=233 addresses .275 (red).
    for (const [x, expected] of [[173, [0, 140, 0, 255]], [233, [239, 0, 0, 255]]] as const) {
      const actual = tiled.getImageData(x, 106, 1, 1).data
      if (actual.some((value, index) => Math.abs(value - expected[index]) > 2)) {
        throw new Error(`Tile ${flat ? 'Flat' : 'Perspective'} sample ${x}: ${actual} versus ${expected}`)
      }
    }
    const outsideAlpha = render(false, flat).getImageData(173, 106, 1, 1).data[3]
    if (outsideAlpha !== 0) throw new Error(`Legacy clip alpha changed: ${outsideAlpha}`)
  }
}

function App(){
  const [initial]=useState(fixture),editor=useEditorState(initial.scene),snap=useSnapSettings({persist:false}),[time,setTime]=useState(0),[image,setImage]=useState<HTMLImageElement|null>(null),[selection,setSelection]=useState<MeshSelectionSummary|null>(null),[status,setStatus]=useState(''),[output,setOutput]=useState<{url:string;release:()=>void}|null>(null)
  const scene=editor.scene,layer=scene.layers.find(l=>l.id==='surface')!,view=editor.viewportProjection??'perspective',frame=useMemo(()=>evaluateSceneFrame(scene,time),[scene,time]),assets:AssetElementMap=useMemo(()=>new Map(image?[['flower-art',image]]:[]),[image])
  useEffect(()=>{snap.setEnabled(false);const img=new Image();img.onload=()=>setImage(img);img.src=initial.art.toDataURL()},[initial])
  useEffect(()=>()=>{if(output){URL.revokeObjectURL(output.url);output.release()}},[output])
  const posed=materializeRenderScene(scene,frame.overrides),mesh=posed.layers.find(l=>l.id==='surface')!,projected=projectSpatialVertices(spatialFrame(posed,frame.overrides,time)!,mesh)
  const select=(ids:readonly string[])=>setSelection({layerId:layer.id,mode:'point',ids,topologyHash:layer.mesh2d!.geometry.topology.topologyHash,modifierId:null,selected:ids.length,vertices:layer.mesh2d!.geometry.topology.vertexIds.length,edges:0,faces:0,quads:0})
  const modifierProps:GeometryEditPanelProps={layer,selectedPointId:null,getScene:editor.getScene,getRevision:editor.getRevision,getDocumentSignal:editor.getDocumentSignal,isTransactionActive:editor.isTransactionActive,dispatchCommand:editor.dispatchCommand,onSelectLayer:()=>{},onClearPoint:()=>setSelection(null),onLayerChange:next=>editor.dispatchCommand(makeUpdateLayerCmd(next.id,next,layer)),viewportProjection:view}
  return <main className="flex h-screen flex-col bg-slate-950 text-slate-100"><header className="flex flex-wrap items-center gap-3 border-b border-slate-700 p-3 text-sm"><h1>Native vertex Z · textured flower</h1><button onClick={editor.undo}>Undo depth</button><button onClick={editor.redo}>Redo depth</button><label>Time<input aria-label="Depth mesh time" type="number" min={0} max={2000} value={time} onChange={e=>setTime(Number(e.target.value))}/></label>
    <label>Inspect<select aria-label="Depth inspection" value={view} onChange={e=>editor.setViewportProjection?.(e.target.value as 'flat2d'|'perspective')}><option value="perspective">Perspective</option><option value="flat2d">Flat 2D</option></select></label>
    <button onClick={()=>{try{const before=scene,next=parseSceneJson(JSON.stringify(scene));editor.dispatchCommand({label:'Roundtrip vertex depth',execute:()=>next,undo:()=>before});setStatus('Portable XYZ source reopened')}catch(error){setStatus(String(error))}}}>Portable depth round trip</button>
    <button onClick={()=>{try{setStatus(`Identity UV: ${pixelProof(scene,assets)} native pixel channels passed`)}catch(error){setStatus(String(error))}}}>Check identity UV pixels</button>
    <button onClick={async () => {
      try { await tiledPixelProof(scene); setStatus('Tile pixels passed: Flat 2D, Perspective and legacy clipping') }
      catch (error) { setStatus(String(error)) }
    }}>Check tiled UV pixels</button>
    <button onClick={async()=>{try{const result=await acquireRasterImage(scene,assets,{format:'png',timeMs:time});setOutput({url:URL.createObjectURL(result.value.blob),release:()=>result.release()});setStatus(`Output PNG ${result.value.width} × ${result.value.height}; warnings ${result.value.warnings.length}`)}catch(error){setStatus(String(error))}}}>Render depth PNG</button>
    </header><div className="flex min-h-0 flex-1"><div className="min-w-0 flex-1"><SceneCanvas scene={scene} editor={editor} assets={assets} snap={snap} selectedLayerId="surface" onSelectLayer={()=>{}} timeMs={time} overrides={frame.overrides} selectedTimeline={scene.timelines[0]} toolMode="select" geometryEditActive geometryEditMode="point" meshSelection={selection} onMeshSelectionChange={setSelection}/></div>
    <aside className="w-96 shrink-0 space-y-3 overflow-auto border-l border-slate-700 p-3"><MeshSpatialControls layer={layer} scene={scene} view={view} vertexIds={selection?.ids} onSelectVertices={select} dispatch={editor.dispatchCommand} timelineId="motion" keyTimeMs={time} overrides={frame.overrides}/><ModifierStackPanel {...modifierProps} layer={layer}/></aside></div>
    <footer className="max-h-36 overflow-auto border-t border-slate-700 p-3 text-xs"><output aria-label="Vertex depth measurements">{JSON.stringify({time,view,outputPerspective:scene.composition.depth25d?.enabled,selected:selection?.ids,lastVertex:layer.mesh2d!.geometry.topology.vertexIds.at(-1),projectedLast:projected.at(-1),bounds:resolveLayerWorldBounds(layer,scene,time,frame.overrides),z:layer.mesh2d!.spatial?.z.filter(n=>n!==0),ops:layer.mesh2d!.spatialOperations,keys:scene.timelines[0].tracks.map(t=>({target:t.target,keys:t.keyframes.length})),status})}</output></footer>
    {output&&<div role="dialog" aria-label="Vertex depth raster preview" className="absolute inset-8 z-[100] overflow-auto rounded border border-slate-500 bg-slate-950 p-4"><button onClick={()=>setOutput(null)}>Close depth raster</button><p>{status}</p><img src={output.url} alt="Native XYZ flower raster" width={400} height={300}/></div>}
  </main>
}
createRoot(document.getElementById('app')!).render(<App/> )
