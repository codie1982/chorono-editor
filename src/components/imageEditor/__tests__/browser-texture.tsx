import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { TextureWorkspace } from '../TextureWorkspace'
import { useEditorState } from '@/app/hooks/useEditorState'
import { emptyScene } from '@/lib/defaults'
import AssetsPanel from '@/components/panels/AssetsPanel'
import type { Asset } from '@/lib/types'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { acquirePortableScene } from '@/lib/export/portable'
import { acquireRasterImage } from '@/lib/export/raster/RasterExportEngine'
import { imagePixelAcceptance } from './pixelAcceptance'
/** Private real workspace/source application acceptance; no user project or
 * hidden browser control state. Public readouts show source/Undo outcomes. */
function App(){
  const [initial]=useState(()=>({...emptyScene(),layers:[],assets:[]})),editor=useEditorState(initial)
  const [open,setOpen]=useState(true),[asset,setAsset]=useState<Asset|undefined>(),[status,setStatus]=useState(''),[preview,setPreview]=useState<string|null>(null)
  return <main style={{height:'100vh',background:'#0b1220',color:'#fff'}}>
    <header style={{padding:16,display:'flex',gap:12}}><button onClick={()=>{setAsset(undefined);setOpen(true)}}>Open Texture View</button><button onClick={editor.undo}>Scene Undo</button><button onClick={editor.redo}>Scene Redo</button>
      <button onClick={async()=>{const lease=await acquirePortableScene(editor.getScene());try{const before=editor.getScene(),next=parseSceneJson(JSON.stringify(lease.value));editor.dispatchCommand({label:'Portable roundtrip',execute:()=>next,undo:()=>before});setStatus('Portable source and images reopened')}finally{lease.release()}}}>Portable round trip</button>
      <button onClick={async()=>{try{const image=await acquireRasterImage(editor.getScene(),new Map(),{format:'png',timeMs:0});try{if(preview)URL.revokeObjectURL(preview);setPreview(URL.createObjectURL(image.value.blob));setStatus('Scene PNG: '+image.value.width+' × '+image.value.height+'; warnings '+image.value.warnings.length)}finally{image.release()}}catch(error){setStatus(String(error))}}}>Scene PNG</button>
      <button onClick={async()=>{try{setStatus('Pixels passed: '+(await imagePixelAcceptance()).join('; '))}catch(error){setStatus(String(error))}}}>Pixel acceptance</button>
    </header>
    <output aria-label="Texture acceptance state">{JSON.stringify({assets:editor.scene.assets.map(a=>({id:a.id,name:a.name,type:a.type,width:a.width,height:a.height,frames:a.editableImage?.frames.length,layers:a.editableImage?.layers.length})),layers:editor.scene.layers.map(l=>({id:l.id,type:l.type,asset:l.image?.assetId??l.frameSequence?.assetId})),undo:editor.canUndo,status})}</output>
    <div style={{width:500,height:450}}><AssetsPanel scene={editor.scene} editor={editor} onEditTexture={a=>{setAsset(a);setOpen(true)}}/></div>
    {preview&&<div role="dialog" aria-label="Scene output" style={{position:'fixed',inset:40,zIndex:110,background:'#182538',overflow:'auto'}}><button onClick={()=>{URL.revokeObjectURL(preview);setPreview(null)}}>Close scene output</button><img src={preview} alt="Native scene output"/></div>}
    {open&&<TextureWorkspace editor={editor} initialAsset={asset} onClose={()=>setOpen(false)}/>}
  </main>
}
createRoot(document.getElementById('app')!).render(<App/> )
