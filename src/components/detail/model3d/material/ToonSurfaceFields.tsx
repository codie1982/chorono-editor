import { cartoonFilm, type ToonSurface } from '@/lib/model3d/material/toonSurface'
import { ModelNumber } from '../ModelNumber'

/** Static slot output controls. Changing family retains dormant ramp and PBR
 * fields as well as every connection. Render Settings owns the scene shader. */
export function ToonSurfaceFields({value,onChange}:{value?:ToonSurface,onChange:(next:ToonSurface|undefined)=>void}) {
  const t = value??cartoonFilm
  const update = (patch:Partial<ToonSurface>)=>onChange({...t,...patch})
  const number = (field:'bands'|'threshold'|'softness'|'specular'|'rim'|'outline',label:string,min=0,max=1) =>
    <ModelNumber label={label} min={min} max={max} value={t[field]} resetValue={cartoonFilm[field]}
      step={field==='bands'?1:field==='outline'?.25:.01} integer={field==='bands'} unit={field==='outline'?'px':undefined}
      onChange={v=>update({[field]:v})} />
  const color = (field:'light'|'shadow'|'ink',label:string)=>
    <label className="flex items-center justify-between gap-2">{label}
      <input type="color" value={t[field]} aria-label={label} onChange={e=>update({[field]:e.target.value})} />
    </label>
  return <fieldset className="grid min-w-0 gap-2 rounded border border-slate-700 p-2 text-xs text-slate-200">
    <legend className="px-1">Material Output</legend>
    <label className="flex items-center justify-between gap-2">Surface
      <select aria-label="Surface family" className="rounded border border-slate-600 bg-slate-800 px-2 py-1"
        value={value?.family??''} onChange={e=>e.target.value?update({family:e.target.value as ToonSurface['family']}):onChange(undefined)}>
        <option value="">From source</option><option value="pbr">PBR</option><option value="unlit">Unlit</option>
        <option value="softToon">Soft Toon</option><option value="celToon">Cel Toon</option>
      </select>
    </label>
    <button type="button" className="rounded border border-slate-600 px-2 py-1 hover:bg-slate-700" onClick={()=>onChange({...cartoonFilm})}>Cartoon Film</button>
    {value && value.family!=='pbr' && <p className="text-slate-300">Choose CPU and Toon in Render Settings. The GPU preview uses the imported GLB surface.</p>}
    {(value?.family==='celToon'||value?.family==='softToon') && <>
      {number('bands','Bands',2,5)}{number('threshold','First threshold',.01,.99)}
      {value.family==='celToon' && number('softness','Softness')}
      {color('shadow','Shadow tint')}{color('light','Light tint')}
      {number('specular','Highlight')}{number('rim','Rim light')}{number('outline','Outline width',0,16)}
      {t.outline>0 && color('ink','Outline color')}
    </>}
  </fieldset>
}
