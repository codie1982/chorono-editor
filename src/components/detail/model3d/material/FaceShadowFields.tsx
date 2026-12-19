'use client'
import { useEffect, useRef, useState } from 'react'
import type { FaceUvSource } from '@/lib/model3d/material/faceUvProtection'
import { FaceUvProtection } from './FaceUvProtection'
import { FaceMaskPainter } from './FaceMaskPainter'
import { ModelNumber } from '../ModelNumber'
import { addFaceDirection, newToonFace, packFaceMask, validToonFace, type ToonFace } from '@/lib/model3d/material/toonFace'

/** Keep mask drafts private until Apply. Stale image reads never write to another slot. */
export function FaceShadowFields({value,onChange,uvSource}:{uvSource?:FaceUvSource;value?:ToonFace|null;onChange:(face:ToonFace|null)=>void}){
  const [draft,setDraft]=useState<ToonFace|null>(null)
  const [size,setSize]=useState(128)
  const [message,setMessage]=useState('')
  const [selected,select]=useState(-2)
  const [generation,setGeneration]=useState(0)
  const [island,setIsland]=useState<string>()
  useEffect(()=>{setIsland(undefined)},[value,uvSource?.revision,!!draft,draft?.headId])
  const ticket=useRef(0)
  useEffect(()=>{setDraft(null);setMessage('');select(-2);return ()=>{ticket.current++}},[value])
  const mask=draft && (selected===-2?draft.faceMask:selected===-1?draft.protectMask:draft.directions[selected]?.mask)
  const button="min-h-8 rounded border border-slate-600 px-2 hover:bg-slate-700 focus-visible:outline-sky-300 disabled:opacity-50"
  const update=(next:Partial<ToonFace>)=>{ticket.current++;if(draft)setDraft({...draft,...next});setMessage('')}
  /** Write only the selected UV plane. The slot is unchanged until Apply masks. */
  function applyBits(bits:string){
    if (!draft) return
    update(selected===-2?{faceMask:bits}:selected===-1?{protectMask:bits}:
      {directions:draft.directions.map((d,i)=>i===selected?{...d,mask:bits}:d)})
  }
  /** Read normalized grayscale data only. Reject wrong dimensions without overwriting a mask. */
  async function load(file:File){
    if(!draft)return
    const current=++ticket.current
    try {
      if(file.type!=='image/png'||file.size>8*1024**2)throw Error('Choose a PNG up to 8 MiB.')
      const image=await createImageBitmap(file,{colorSpaceConversion:'none'})
      try {
        if(current!==ticket.current)return
        if(image.width!==draft.size||image.height!==draft.size)throw Error('Choose a square PNG matching the mask size.')
        const source=document.createElement('canvas')
        source.width=source.height=draft.size
        const ctx=source.getContext('2d')!
        ctx.drawImage(image,0,0)
        const rgba=ctx.getImageData(0,0,draft.size,draft.size).data
        const bits=packFaceMask(draft.size,(x,y)=>{const i=4*(x+y*draft.size);return rgba[i]>=128&&rgba[i+3]>=128})
        setGeneration(n=>n+1)
        applyBits(bits)
      } finally {image.close()}
    }catch(e){if(current===ticket.current)setMessage(e instanceof Error?e.message:'Cannot read mask')}
  }
  const valid=draft && validToonFace(draft)
  const direction=draft?.directions[selected]
  return <details className="min-w-0">
    <summary className="cursor-pointer py-2">Face Shadow SDF · {value?'On':'Off'}</summary>
    <div className="grid min-w-0 gap-2">
      <p>CPU Toon · UV0 · Directional key. White marks the face, protected pixels or lit side. Uses the slot’s shadow and light colors.</p>
      {!draft?<div className="flex flex-wrap gap-2">
        {!value&&<label className="grid w-full gap-1">Mask resolution
          <select className="w-full rounded bg-slate-800 p-2" value={size} onChange={e=>setSize(Number(e.target.value))}>
            {[64,128,256,512,1024].map(n=><option key={n} value={n}>{n} × {n} px</option>)}
          </select>
        </label>}
        <button type="button" className={button} onClick={()=>setDraft(value??newToonFace(size))}>{value?'Edit masks':'Set up face masks'}</button>
        {value&&<button type="button" className={button} onClick={()=>onChange(null)}>Disable</button>}
      </div>:<>
        <label>Head node ID<input className="w-full rounded bg-slate-800 p-2" value={draft.headId}
          onChange={e=>update({headId:e.target.value})}/></label>
        <p>Use @surface for a rigid face. For a rig use the head node ID from the selected instance.</p>
        <label>Directional light ID<input className="w-full rounded bg-slate-800 p-2" value={draft.keyId}
          onChange={e=>update({keyId:e.target.value})}/></label>
        <ModelNumber label="Influence" value={draft.amount} min={0} max={1} step={.01} resetValue={1} onChange={amount=>update({amount})}/>
        <ModelNumber label="Distance range" unit="texels" integer min={1} max={128} step={1} resetValue={16}
          value={draft.rangeTexels} onChange={rangeTexels=>update({rangeTexels,softnessTexels:Math.min(draft.softnessTexels,rangeTexels)})}/>
        <ModelNumber label="Softness" unit="texels" value={draft.softnessTexels} min={0} max={draft.rangeTexels} resetValue={1}
          onChange={softnessTexels=>update({softnessTexels})}/>
        <label>UV mask<select className="w-full rounded bg-slate-800 p-2" value={selected}
          onChange={e=>{ticket.current++;select(Number(e.target.value));setMessage('')}}>
          <option value={-2}>Face area</option><option value={-1}>Protect eyes and lips</option>
          {draft.directions.map((d,i)=><option value={i} key={i}>Light at {d.degrees}°</option>)}
        </select></label>
        {direction&&<ModelNumber label="Light angle" unit="deg" step={1} min={-180} max={179.999}
          value={direction.degrees} onChange={degrees=>update({
            directions:draft.directions.map((d,i)=>i===selected?{...d,degrees}:d),
          })}/>}
        <div className="flex flex-wrap gap-2">
          <button className={button} type="button" disabled={draft.directions.length>=32} onClick={()=>{
            const {directions,index}=addFaceDirection(draft.directions)
            update({directions})
            select(index)
          }}>Add direction</button>
          {direction&&<button className={button} type="button" disabled={draft.directions.length<=3}
            onClick={()=>{update({directions:draft.directions.filter((_,i)=>i!==selected)});select(-2)}}>Remove direction</button>}
        </div>
        {uvSource && <FaceUvProtection source={uvSource} face={draft} onApply={(protectMask,area)=>{
          update({protectMask});select(-1);setIsland(area);setGeneration(n=>n+1)
        }}/>}
        {island && <p>Brush limited to active UV cells. Apply masks to save protection.</p>}
        {mask && <FaceMaskPainter key={generation+'-'+selected} size={draft.size} mask={mask}
          restricted={!!island} area={island??(selected===-2?undefined:draft.faceMask)} onChange={applyBits}/>}
        <p>White marks the active mask. Blue shows the face area. A vertical key light uses the original Toon bands.</p>
        <label>Replace with {draft.size} × {draft.size} grayscale PNG
          <input type="file" className="w-full py-2" accept="image/png" onChange={e=>{
            const file=e.target.files?.[0];e.target.value='';if(file)void load(file)}}/>
        </label>
        {!valid&&<p role="alert">{!draft.headId||!draft.keyId?'Enter a head and directional light ID.':
          !/[1-9a-f]/.test(draft.faceMask)?'Include white pixels in the face area.':
          'Keep angles in increasing order with less than 180° between neighbors, including the last and first.'}</p>}
        {message&&<p role="alert">{message}</p>}
        <div className="flex flex-wrap gap-2">
          <button className={button} type="button" disabled={!valid||!!message} onClick={()=>{ticket.current++;onChange(draft);setDraft(null)}}>Apply masks</button>
          <button className={button} type="button" onClick={()=>{ticket.current++;setDraft(null);select(-2);setMessage('')}}>Cancel</button>
        </div>
      </>}
    </div>
  </details>
}
