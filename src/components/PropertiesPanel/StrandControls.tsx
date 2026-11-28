'use client'
import { useEffect,useState } from 'react'
import type { ChronoScene,Layer } from '@/lib/types'
import type { PivotPicking } from '@/components/rig2d/usePivotPicking'
import { supportsPivotLink } from '@/lib/rig2d/frame'
const control='rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-xs text-slate-100 focus-visible:outline-sky-300 disabled:opacity-40'
/** Ordered bone binding and explicit wind/collider drafts. Existing skin weights
 * remain authored by Skin tools; this panel only supplies the bones' motion. */
export function StrandControls({layer,scene,picking}:{layer:Layer;scene:ChronoScene;picking:PivotPicking}){
  const source=layer.strand2d,[nodes,setNodes]=useState<readonly string[]>(source?.nodes??[layer.id]),[add,setAdd]=useState(''),[draft,setDraft]=useState(source),[collider,setCollider]=useState('')
  useEffect(()=>{setDraft(source);setNodes(source?.nodes??[layer.id])},[source,layer.id])
  const peers=scene.layers.filter(l=>l.parentId===layer.parentId&&supportsPivotLink(l)&&!l.mesh2d?.skin&&!nodes.includes(l.id))
  const disabled=picking.disabled||!!picking.pick
  const field=(key:'frequencyHz'|'dampingRatio'|'tipFlexibility'|'maxAngleDeg'|'inertia'|'radiusPx',label:string,min:number,max:number,step:number)=>draft&&<label className="flex items-center justify-between gap-2">{label}<input aria-label={label} className={control+' w-24'} type="number" min={min} max={max} step={step} value={draft[key]} onChange={e=>setDraft({...draft,[key]:Number(e.target.value)})}/></label>
  return <details className="border-t border-slate-700 pt-3" open={!!source}><summary>Automatic hair / wind bones</summary><fieldset disabled={disabled} className="mt-3 space-y-2">
    <p className="text-slate-400">Root → bones → tip locator. Bind the drawn hair mesh with the existing Skin tools. This controller pins the root and moves those bones.</p>
    <ol>{nodes.map((id,i)=><li key={id} className="flex items-center gap-2">{i+1}. {scene.layers.find(l=>l.id===id)?.name??id}{i>0&&<><button className={control} aria-label={'Move strand bone up '+id} disabled={i===1} onClick={()=>setNodes(a=>{const b=[...a];[b[i-1],b[i]]=[b[i],b[i-1]];return b})}>↑</button><button className={control} aria-label={'Remove strand bone '+id} onClick={()=>setNodes(nodes.filter(n=>n!==id))}>Remove</button></>}</li>)}</ol>
    <select aria-label="Add strand bone" className={control} value={add} onChange={e=>setAdd(e.target.value)}><option value="">Choose next bone / tip</option>{peers.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select><button className={control} disabled={!add||nodes.length>=16} onClick={()=>{setNodes([...nodes,add]);setAdd('')}}>Add bone to strand</button>
    <button className={control} disabled={nodes.length<2||!!source?.enabled} onClick={()=>picking.strand(layer.id,{kind:'bind',nodes})}>{source?'Rebind source bone pose':'Bind automatic strand'}</button>
    {source&&<p className="text-slate-400">Disable and apply automatic motion before rebinding the source bone pose.</p>}
    {draft&&<><label className="flex gap-2"><input aria-label="Enable automatic strand" type="checkbox" checked={draft.enabled} onChange={e=>setDraft({...draft,enabled:e.target.checked})}/>Enabled</label>
    {field('frequencyHz','Strand frequency (Hz)',1,8,.1)}{field('dampingRatio','Strand damping ratio',.5,1.5,.05)}{field('tipFlexibility','Strand tip flexibility',0,2,.1)}{field('maxAngleDeg','Strand bend limit (deg)',0,170,1)}{field('inertia','Strand root inertia',0,2,.1)}{field('radiusPx','Strand collision radius (px)',0,1000,1)}
    {(['x','y','gust','frequencyHz','seed','startMs','endMs'] as const).map(k=><label key={k} className="flex items-center justify-between gap-2">Wind {k}<input className={control+' w-24'} aria-label={'Strand wind '+k} type="number" step={k==='gust'||k==='frequencyHz'?.1:1} value={draft.wind[k]} onChange={e=>setDraft({...draft,wind:{...draft.wind,[k]:Number(e.target.value)}})}/></label>)}
    <p className="text-slate-400">Wind X/Y: composition px/s². Start/end: composition ms. Circle colliders are independent planar layers; collision projection can reject impossible poses.</p>
    {draft.colliders.map((c,i)=><div key={c.layerId+'-'+i} className="space-y-1 border border-slate-700 p-2"><span>{scene.layers.find(l=>l.id===c.layerId)?.name??c.layerId}</span>{(['x','y','radiusPx'] as const).map(k=><label key={k} className="flex justify-between">Collider {k}<input aria-label={'Strand collider '+i+' '+k} className={control+' w-24'} type="number" value={k==='radiusPx'?c.radiusPx:c.center[k]} onChange={e=>setDraft({...draft,colliders:draft.colliders.map((item,j)=>j!==i?item:k==='radiusPx'?{...item,radiusPx:Number(e.target.value)}:{...item,center:{...item.center,[k]:Number(e.target.value)}})})}/></label>)}<button className={control} onClick={()=>setDraft({...draft,colliders:draft.colliders.filter((_,j)=>i!==j)})}>Remove circle</button></div>)}
    <select aria-label="Strand collider layer" className={control} value={collider} onChange={e=>setCollider(e.target.value)}><option value="">Choose circle owner</option>{scene.layers.filter(l=>!nodes.includes(l.id)&&l.type!=='audio').map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select><button className={control} disabled={!collider||draft.colliders.length>=8} onClick={()=>{setDraft({...draft,colliders:[...draft.colliders,{layerId:collider,center:{x:0,y:0},radiusPx:20}]});setCollider('')}}>Add collision circle</button>
    <button className={control} onClick={()=>{const {version,nodes:ids,rest,tipArtOffsetDeg,...patch}=draft;void version;void ids;void rest;void tipArtOffsetDeg;picking.strand(layer.id,{kind:'configure',patch})}}>Apply strand settings</button><button className={control} onClick={()=>picking.strand(layer.id,{kind:'remove'})}>Remove automatic strand</button>
    <p className="text-slate-400">120 Hz, four-second warmup; authored timeline roots. Full cloth, self-collision and state-machine input history require separate adapters.</p></>}
    {picking.strandIssues.filter(i=>i.ownerId===layer.id).map(i=><p role="alert" className="text-amber-200" key={i.message}>{i.message}</p>)}
  </fieldset></details>
}
