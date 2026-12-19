import { useRef, useState } from 'react'
import { newToonRegion, type RegionMark, type ToonRegion } from '@/lib/model3d/material/toonSurface'
import { ModelNumber } from '../ModelNumber'

const button='min-h-7 rounded border border-slate-600 px-2 hover:bg-slate-700 disabled:opacity-40'

/** Paint a mask in GLB UV0, origin top left. One stroke is one edit.
 * Black restores the first look. CPU Mask also shows the sampled map. */
export function ToonRegionFields({region,onChange}:{region?:ToonRegion|null;onChange:(r:ToonRegion|null)=>void}) {
  const [radius,setRadius]=useState(.04),[value,setValue]=useState(1)
  const [pending,setPending]=useState<RegionMark[]>([])
  const stroke=useRef<RegionMark[]|null>(null)
  if(!region) return <button className={button} type="button" onClick={()=>onChange(newToonRegion())}>Add painted region</button>
  const patch=(p:Partial<ToonRegion>)=>onChange({...region,...p})
  const paint=(event:React.PointerEvent<SVGSVGElement>)=>{
    const list=stroke.current
    if(!list || list.length+region.marks.length>=256) return
    const box=event.currentTarget.getBoundingClientRect()
    const u=(event.clientX-box.left)/box.width,v=(event.clientY-box.top)/box.height
    const last=list.at(-1)
    if(u<0 || u>1 || v<0 || v>1 || last && Math.hypot(last.u-u,last.v-v)<radius/3) return
    list.push({u,v,radius,value})
    setPending([...list])
  }
  return <fieldset className="grid gap-2 border-t border-slate-700 pt-2">
    <legend>Region · UV0</legend>
    <label>Mask source <select className="rounded bg-slate-800 p-1" value={region.source}
      onChange={e=>patch({source:e.target.value as ToonRegion['source']})}>
      <option value="paint">Paint only</option><option value="occlusion">Occlusion red + paint</option>
    </select></label>
    <p>White selects the second look. Paint black to protect eyes or brows. CPU Mask shows the combined result.</p>
    <svg viewBox="0 0 1 1" aria-label="Paint region in UV0" role="img" className="mx-auto aspect-square w-full max-w-48 touch-none cursor-crosshair rounded border border-slate-500 bg-black"
      onPointerDown={e=>{if(e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);stroke.current=[];paint(e)}}
      onPointerMove={paint} onPointerCancel={()=>{stroke.current=null;setPending([])}}
      onPointerUp={()=>{if(stroke.current?.length)patch({marks:[...region.marks,...stroke.current]});stroke.current=null;setPending([])}}>
      {[...region.marks,...pending].map(({u,v,radius:r,value:k},i)=><circle key={i} cx={u} cy={v} r={r} fill={`rgb(${k*255} ${k*255} ${k*255})`}/>)}
    </svg>
    <ModelNumber label="Brush radius" unit="UV" value={radius} min={.001} max={1} step={.005} resetValue={.04} onChange={setRadius}/>
    <ModelNumber label="Mask value" value={value} min={0} max={1} step={.05} resetValue={1} onChange={setValue}/>
    <div className="flex flex-wrap gap-1">
      <button type="button" className={button} onClick={()=>setValue(0)}>Protect</button>
      <button type="button" className={button} onClick={()=>setValue(1)}>Paint</button>
      <button type="button" className={button} onClick={()=>patch({marks:[]})}>Clear {region.marks.length}/256</button>
    </div>
    {region.marks.length===256&&<p role="status">Brush limit reached. Clear or undo the last stroke.</p>}
    {(['light','shadow'] as const).map(key=><label key={key} className="flex justify-between">Region {key}
      <input aria-label={'Region '+key} type="color" value={region[key]} onChange={e=>patch({[key]:e.target.value})}/></label>)}
    <ModelNumber label="Region threshold" value={region.threshold} min={0} max={1} step={.01} resetValue={.37} onChange={threshold=>patch({threshold})}/>
    <ModelNumber label="Ink contribution" value={region.ink} min={0} max={1} step={.05} resetValue={1} onChange={ink=>patch({ink})}/>
    <ModelNumber label="Palette amount" value={region.amount} min={0} max={1} step={.05} resetValue={0} onChange={amount=>patch({amount})}/>
    <div className="flex flex-wrap gap-1">{region.palette.map((c,i)=><input key={i} type="color" aria-label={'Fixed color '+(i+1)}
      value={c} onChange={e=>patch({palette:region.palette.map((v,k)=>i===k?e.target.value:v)})}/>)}
      <button type="button" className={button} disabled={region.palette.length>=8} onClick={()=>patch({palette:[...region.palette,'#ffffff']})}>Add color</button>
      <button type="button" className={button} disabled={region.palette.length<=1} onClick={()=>patch({palette:region.palette.slice(0,-1)})}>Remove last</button>
    </div>
    <button type="button" className={button} onClick={()=>onChange(null)}>Remove region</button>
  </fieldset>
}
