'use client'
import { useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import { helperName, pixelsPerUnit, type ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'
import { isPhysicsHelperKind } from '@/lib/geometry/guides/physicsHelper'
import { upstream, type HelperLink } from '@/lib/geometry/guides/helperLinks'
import type { HelperSelection } from './HelperSelection'

const labels = {
  center:'Center', point:'First point', tangent:'Tangent', intersection:'Intersection',
  gap:'Box gap', measurement:'Measure between boxes',
} as const

/** Provide an explicit alternative to transient Snap. By design, a helper may
 * have one driver. There is no layer picker and no implicit binding on drag. */
export function HelperLinkControls({ state, helper }: { state:HelperSelection; helper:ViewportHelper }) {
  const [kind,setKind] = useState<HelperLink['kind']>(helper.kind==='distance' ? 'measurement':'center')
  const [source,setSource] = useState(''), [other,setOther] = useState('')
  const [side,setSide] = useState<'right'|'left'|'top'|'bottom'>('right')
  const [branch,setBranch] = useState<0|1>(0)
  const [gapPx,setGap] = useState(20)
  const { id, link } = helper
  if (isPhysicsHelperKind(helper.kind)) return null
  const disabled = state.disabled || !!helper.locked
  const button = 'rounded border border-slate-500 px-2 py-1.5 text-xs disabled:opacity-50'
  if (link) return <section className="grid gap-2">
    <strong>Snap &amp; Link · {labels[link.kind]}</strong>
    {upstream(link).map((key,i)=>{
      const row=state.helpers.find(item=>item.id===key)
      return <p key={key}>{link.kind==='measurement' ? i?'Moving · ':'Fixed · ':''}{row ? helperName(row,state.helpers.indexOf(row)):key}</p>
    })}
    <button type="button" disabled={disabled} className={button} onClick={()=>state.edit({kind:'unlink',id})}>Unlink</button>
  </section>
  const available=state.helpers.filter(row=>row.id!==id && !row.hidden)
  const choices = (Object.keys(labels) as HelperLink['kind'][]).filter(value=>
    value==='measurement'?helper.kind==='distance':value==='gap'?helper.kind==='box':
    value==='intersection'||value==='tangent'?helper.kind==='point':true)
  const options=(second:boolean)=>available.filter(row=>{
    if (second && row.id===source) return false
    if (kind==='measurement'||kind==='gap') return row.kind==='box'
    if (kind==='intersection') return ['guideLine','tangent','distance'].includes(row.kind)
    if (kind==='tangent') return second?row.kind==='point':['circle','radius','diameter'].includes(row.kind)
    return true
  }).map(row=><option key={row.id} value={row.id}>{helperName(row,state.helpers.indexOf(row))}</option>)
  const pair=kind==='measurement'||kind==='intersection'||kind==='tangent'
  const scale=pixelsPerUnit(state.calibration)
  const confirm=()=>{
    const link:HelperLink=kind==='tangent'?{kind,source,other,branch}:kind==='gap'?{kind,source,side,gapPx}:
      kind==='measurement'||kind==='intersection'?{kind,source,other}:{kind,source}
    state.edit({kind:'link',id,link})
  }
  return <details className="min-w-0">
    <summary className="cursor-pointer py-1 font-semibold">Snap &amp; Link</summary>
    <fieldset className="mt-2 grid min-w-0 gap-2" disabled={disabled}>
      <SelectControl aria-label="Link type" value={kind} onChange={event=>{setKind(event.target.value as typeof kind);setSource('');setOther('')}}>
        {choices.map(key=><option key={key} value={key}>{labels[key]}</option>)}
      </SelectControl>
      <SelectControl aria-label="Reference helper" value={source} onChange={event=>{setSource(event.target.value);setOther('')}}>
        <option value="">{kind==='measurement'?'Fixed box':kind==='tangent'?'Circle':'Reference helper'}</option>{options(false)}
      </SelectControl>
      {pair&&<SelectControl aria-label="Second helper" value={other} onChange={event=>setOther(event.target.value)}>
        <option value="">{kind==='measurement'?'Moving box':kind==='tangent'?'Origin point':'Second helper'}</option>{options(true)}
      </SelectControl>}
      {kind==='gap'&&<>
        <SelectControl aria-label="Side" value={side} onChange={event=>setSide(event.target.value as typeof side)}>
          {['right','left','top','bottom'].map(key=><option value={key} key={key}>{key}</option>)}
        </SelectControl>
        <div>Gap ({state.calibration.unit})<ScrubInput fieldLabel="Linked gap" value={gapPx/scale} min={0} resetValue={20/scale} onChange={v=>setGap(v*scale)} /></div>
      </>}
      {kind==='tangent'&&<SelectControl aria-label="Contact" value={branch} onChange={event=>setBranch(event.target.value==='0'?0:1)}>
        <option value="0">Contact 1</option><option value="1">Contact 2</option>
      </SelectControl>}
      <button type="button" className={button} disabled={!source||pair&&!other} onClick={confirm}>Link</button>
      <p className="text-slate-400">Helpers only. Layer animation and physics drivers are unavailable.</p>
    </fieldset>
  </details>
}
