import type { FaceUvSource } from '@/lib/model3d/material/faceUvProtection'
import { FaceShadowFields } from './FaceShadowFields'
import { ToonRegionFields } from './ToonRegionFields'
import { cartoonFilm, defaultEdges, toonViews, type ToonSurface } from '@/lib/model3d/material/toonSurface'
import { ModelNumber } from '../ModelNumber'

/** Static slot output controls. Changing family retains dormant ramp and PBR
 * fields as well as every connection. Render Settings owns the scene shader. */
export function ToonSurfaceFields({value,onChange,uvSource}:{uvSource?:FaceUvSource,value?:ToonSurface,onChange:(next:ToonSurface|undefined)=>void}) {
  const t = value??cartoonFilm
  const update = (patch:Partial<ToonSurface>)=>onChange({...t,...patch})
  const edges=t.edges??defaultEdges
  const stops=t.stops??Array.from({length:t.bands-2},(_,i)=>t.threshold+(1-t.threshold)*(i+1)/(t.bands-1))
  const number = (field:'bands'|'threshold'|'softness'|'specular'|'rim'|'outline',label:string,min=0,max=1) =>
    <ModelNumber label={label} min={min} max={max} value={t[field]} resetValue={cartoonFilm[field]}
      step={field==='bands'?1:field==='outline'?.25:.01} integer={field==='bands'} unit={field==='outline'?'px':undefined}
      onChange={v=>update(field==='bands'?{bands:v,stops:undefined}:field==='threshold' && v>=(stops[0]??1)?{threshold:v,stops:undefined}:{[field]:v})} />
  const color = (field:'light'|'shadow'|'ink',label:string)=>
    <label className="flex items-center justify-between gap-2">{label}
      <input type="color" value={t[field]} aria-label={label} onChange={e=>update({[field]:e.target.value})} />
    </label>
  return <fieldset className="grid min-w-0 gap-2 rounded border border-slate-700 p-2 text-xs text-slate-200">
    <legend className="px-1">Material Output</legend>
    <label className="flex items-center justify-between gap-2">Surface
      <select aria-label="Surface family" className="rounded border border-slate-600 bg-slate-800 px-2 py-1"
        value={value?.family??''} onChange={e=>e.target.value?update({family:e.target.value as ToonSurface['family'],face:e.target.value==='celToon'?t.face:null}):onChange(undefined)}>
        <option value="">From source</option><option value="pbr">PBR</option><option value="unlit">Unlit</option>
        <option value="softToon">Soft Toon</option><option value="celToon">Cel Toon</option>
      </select>
    </label>
    <button type="button" className="rounded border border-slate-600 px-2 py-1 hover:bg-slate-700" onClick={()=>onChange({...cartoonFilm})}>Cartoon Film</button>
    {value && value.family!=='pbr' && <p className="text-slate-300">Choose CPU Toon for full material controls or GPU Geometry v4 for contours.</p>}
    {(value?.family==='celToon'||value?.family==='softToon') && <>
      {number('bands','Bands',2,5)}{number('threshold','First threshold',.01,.99)}
      {stops.map((s,i)=><ModelNumber key={i} label={'Transition '+(i+2)} value={s}
        min={(stops[i-1]??t.threshold)+.0001} max={(stops[i+1]??1)-.0001} step={.001}
        resetValue={t.threshold+(1-t.threshold)*(i+1)/(t.bands-1)}
        onChange={v=>update({stops:stops.map((x,k)=>i===k?v:x)})}/>)}
      {value.family==='celToon' && number('softness','Softness')}
      {color('shadow','Shadow tint')}{color('light','Light tint')}
      {number('specular','Highlight')}{number('rim','Rim light')}{number('outline','Outline width',0,16)}
      {t.outline>0 && <>
        {color('ink','Outline color')}
        <details className="min-w-0 rounded border border-slate-700 px-2 py-1">
          <summary className="cursor-pointer py-1 focus-visible:outline-sky-300">Outline sources · CPU</summary>
          <div className="grid gap-2 py-1">
            {(['silhouette','depth','normal'] as const).map(k=><div key={k} className="grid min-w-0 gap-1">
              <label className="flex min-h-6 items-center gap-2">
                <input type="checkbox" checked={edges[k]} onChange={e=>update({edges:{...edges,[k]:e.target.checked}})}/>
                {{silhouette:'Silhouette & object boundaries',depth:'Depth breaks',normal:'Geometric creases'}[k]}
              </label>
              {k==='depth' && edges.depth && <ModelNumber label="Depth difference" min={0} max={100} step={.1} unit="%"
                value={edges.depthPercent} resetValue={1} onChange={depthPercent=>update({edges:{...edges,depthPercent}})}/>}
              {k==='normal' && edges.normal && <ModelNumber label="Face angle" min={0} max={180} step={1} unit="°"
                value={edges.normalDegrees} resetValue={45} onChange={normalDegrees=>update({edges:{...edges,normalDegrees}})}/>}
            </div>)}
            <p className="text-slate-300" role="status">{edges.silhouette||edges.depth||edges.normal
              ? 'Use Contour view to inspect the enabled sources together.' : 'All outline sources are off.'}</p>
            <button type="button" className="justify-self-start rounded border border-slate-600 px-2 py-1 hover:bg-slate-700"
              onClick={()=>update({edges:undefined})}>Reset sources</button>
          </div>
        </details>
      </>}
      {(['keyGain','fillGain'] as const).map(k=><ModelNumber key={k} label={k==='keyGain'?'Key light':'Fill lights'}
        value={t[k]??1} min={0} max={4} step={.05} resetValue={1} onChange={v=>update({[k]:v})}/>)}
      {(['castShadow','receiveShadow'] as const).map(k=><label key={k} className="flex items-center gap-2">
        <input type="checkbox" checked={t[k]??true} onChange={e=>update({[k]:e.target.checked})}/>
        {k==='castShadow'?'Cast shadows':'Receive shadows'}</label>)}
      <label className="flex items-center justify-between">CPU render view
        <select className="rounded bg-slate-800 p-1" value={t.view??'composite'} onChange={e=>update({view:e.target.value as ToonSurface['view']})}>
          {toonViews.map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}
        </select>
      </label>
      {t.view && t.view!=='composite' && <p role="status">Output includes this diagnostic view. Choose Composite for the finished film.</p>}
      {t.family==='celToon'&&<FaceShadowFields uvSource={uvSource} value={t.face} onChange={face=>update({face})}/>}
      <ToonRegionFields region={t.region} onChange={region=>update({region})}/>
      <details><summary>Render and GLB support</summary>
        <p>CPU Toon supports UV0 and UV1, linear mask data and two shaded colors. Base color is sRGB. Normal maps use linear data. Green direction is converted once during GLB capture.</p>
        <p>Standard GLB viewers omit dynamic bands and ink. Height conversion needs texel scale and tangent direction. Physical surface mixing, coat, transmission and subsurface are unavailable.</p>
      </details>
    </>}
  </fieldset>
}
