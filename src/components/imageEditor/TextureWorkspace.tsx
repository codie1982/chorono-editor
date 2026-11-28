'use client'
import { useState,useRef,useEffect } from 'react'
import type { Asset } from '@/lib/types'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { readImageDocumentPackage } from '@/lib/asset/imageDocument/output'
import { imageDocumentFromAsset } from '@/lib/asset/imageDocument/sceneAdapter'
import type { ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import { ImageEditorWorkspace } from './ImageEditorWorkspace'
import AssetThumbnail from '../panels/assets/AssetThumbnail'
import styles from './imageEditor.module.css'
/** Texture View is the source browser; double-click/Edit opens Texture Mode
 * for that exact asset. New texture opens the same editor with an empty source.
 * No scene/mode replacement occurs; all uses update only on explicit Apply. */
export function TextureWorkspace({editor,initialAsset,onClose,onApplied,embedded=false,onEditingChange}:{editor?:EditorStateReturn;initialAsset?:Asset;onClose:()=>void;onApplied?:(layerId?:string)=>void;embedded?:boolean;onEditingChange?:(editing:boolean)=>void}){
  const assets=editor?.scene.assets??[]
  const [initial]=useState(()=>{
    if(!initialAsset)return {entry:null,error:''}
    try{return {entry:{asset:initialAsset,draft:imageDocumentFromAsset(initialAsset,assets)},error:''}}catch(cause){return {entry:null,error:String(cause)}}
  })
  const [entry,setEntry]=useState<{asset?:Asset;draft:ImageDocumentSnapshot}|null>(initial.entry)
  const [error,setError]=useState(initial.error),[loading,setLoading]=useState(false),input=useRef<HTMLInputElement>(null),load=useRef<AbortController|null>(null)
  useEffect(()=>()=>load.current?.abort(),[])
  const editing=entry!==null
  useEffect(()=>{onEditingChange?.(editing);return()=>onEditingChange?.(false)},[editing,onEditingChange])
  const [saved,setSaved]=useState(false)
  const open=(asset?:Asset)=>{try{setError('');setSaved(false);setEntry({asset,draft:imageDocumentFromAsset(asset,assets)})}catch(cause){setError(String(cause))}}
  if(entry)return <ImageEditorWorkspace key={entry.draft.document.id} initial={entry.draft} asset={entry.asset} assets={assets} editor={editor} onClose={()=>setEntry(null)} assetWorkspace={embedded} onApplied={id=>{setSaved(true);onApplied?.(id)}}/>
  return <section className={`${styles.workspace} ${embedded?styles.embedded:''}`} role={embedded?'region':'dialog'} aria-modal={embedded?undefined:true} aria-label={embedded?'Texture Edit':'Texture View'} onKeyDown={e=>{if(e.key==='Escape')onClose();e.stopPropagation()}}>
    <header className={styles.header}>{!embedded&&<button autoFocus onClick={onClose}>Back to scene</button>}<strong>{embedded?'Texture Edit':'Texture View'}</strong><span className={styles.grow}/><button className={styles.primary} onClick={()=>open()}>New texture / sprite</button><button disabled={loading} onClick={()=>input.current?.click()}>Open source document</button></header>
    <input hidden ref={input} type="file" accept=".json,.choronoimage" onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;load.current?.abort();const controller=new AbortController();load.current=controller;setLoading(true);try{const source=await readImageDocumentPackage(file,controller.signal);if(controller.signal.aborted)return;setEntry({draft:source});setError('')}catch(cause){if(!controller.signal.aborted)setError(String(cause))}finally{if(!controller.signal.aborted)setLoading(false)}}}/>
    {saved&&<p role="status" className={styles.status}>Saved to project assets.</p>}
    {loading&&<p role="status">Opening source…</p>}
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    <main style={{padding:24,overflow:'auto'}}><p className={styles.note}>Double-click a texture to open its drawing layers in Texture Mode. Ordinary images open as a protected source layer.</p>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(180px,1fr))',gap:16,marginTop:20}}>
        {assets.filter(a=>['image','spriteSheet'].includes(a.type)).map(asset=><article key={asset.id} style={{border:'1px solid var(--ie-border)',background:'var(--ie-panel)',borderRadius:8,overflow:'hidden'}} onDoubleClick={()=>open(asset)}>
          <div style={{height:140,position:'relative',display:'flex',justifyContent:'center',background:'#080e18'}}><AssetThumbnail asset={asset}/></div>
          <div style={{padding:12}}><strong>{asset.name}</strong><p className={styles.note}>{asset.width} × {asset.height} · {asset.editableImage?`${asset.editableImage.frames.length} editable frames`:'Image source'}</p><button onClick={()=>open(asset)}>Edit texture</button></div>
        </article>)}
      </div>
      {!assets.some(a=>['image','spriteSheet'].includes(a.type))&&<p style={{marginTop:48}}>No textures yet. Create a new texture or import an image inside Texture Mode.</p>}
    </main>
  </section>
}
