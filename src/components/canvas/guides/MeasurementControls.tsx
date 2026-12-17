'use client'
import { useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import { formatViewportLength, helperAngle, pixelsPerUnit, type ViewportHelper } from '@/lib/geometry/guides/ViewportMeasurement'
import { boundaryMeasures, boxMeasures, circleMeasures, lineMeasures, setBoxArea, setCircleMeasure, setLineMeasures, setTriangleArea, triangleMeasures,
  type BoxConstraint, type FixedPoint } from '@/lib/geometry/guides/measurementGeometry'
import { helperVertices } from '@/lib/geometry/guides/helperHandles'
import type { HelperSelection } from './HelperSelection'

/** Single source for panel and in-place editors. Only display values use the
 * active unit. All operations produce composition-space coordinates, and
 * an invalid constraint leaves the previous source in place. */
export function MeasurementControls({ state, helper, close }: { state: HelperSelection; helper: ViewportHelper; close?(): void }) {
  const [fixed, setFixed] = useState<FixedPoint>('start')
  const [hold, setHold] = useState<BoxConstraint>('ratio')
  const [error, setError] = useState('')
  const { calibration } = state, unit = calibration.unit
  const scale = pixelsPerUnit(calibration)
  const [a, b, c] = helper.points, { kind, id, link } = helper
  if (!b || helper.physics?.layerId) return null
  const disabled = state.disabled || !!helper.locked || !!link
  const length = (v: number) => formatViewportLength(v,calibration)
  const num = (v: number) => Number(v.toFixed(3))
  const area = (v: number | null) => v === null ? 'Unavailable' : num(v/scale**2) + ' ' + unit + '²'
  const direct = (points: ViewportHelper['points']) => state.update(id,{points})
  const field = (name: string, value: number, commit: (v:number)=>void, label = unit as string, readOnly=disabled,
    min: number | undefined = .000001, max?: number) => {
    const factor = label === unit ? scale : label === unit+'²' ? scale**2 : 1
    return <div className="min-w-0 grid gap-1" key={name+label}>{name} {label}
      <ScrubInput fieldLabel={'Measurement '+name} value={value/factor} step={factor===1?1:.01} disabled={readOnly}
        min={Number.isFinite(min)?min:undefined} max={max} integer={name==='Sides'} commitScrubOnRelease onChange={next=>{
          try { setError(''); commit(next*factor); close?.() }
          catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)) }
        }} />
    </div>
  }
  let fields, summary
  if (['distance','guideLine','tangent'].includes(kind)) {
    const line = lineMeasures(a,b)
    const measured = link?.kind==='measurement' && link
    const moving = measured && state.helpers.find(row=>row.id===measured.other)
    const protectedGap = state.disabled || !!helper.locked || !moving || !!moving.locked || !!moving.link
    fields = measured ? <>
      {field('Gap',line.length,lengthPx=>state.edit({kind:'setGap',id,lengthPx}),unit,protectedGap,0)}
      {protectedGap && <p>Unlock the measurement and unlock or unlink the moving box first.</p>}
    </> : <>
      {field('Length',line.length,length=>direct(setLineMeasures(a,b,{length},fixed)),unit,disabled||!!helper.lengthLocked)}
      {field('Angle',line.angle,angle=>direct(setLineMeasures(a,b,{angle},fixed)),'°',disabled,-Infinity)}
      <label className="grid gap-1">Fixed endpoint
        <SelectControl value={fixed} onChange={e=>setFixed(e.target.value as FixedPoint)}>
          <option value="start">Start</option><option value="center">Center</option><option value="end">End</option>
        </SelectControl>
      </label>
      <label className="flex items-center gap-2">
        <CheckboxControl disabled={disabled} checked={!!helper.lengthLocked} onChange={()=>state.update(id,{lengthLocked:!helper.lengthLocked})}/>
        Lock length
      </label>
      {!close && (['x','y'] as const).map(axis=>field('End '+axis.toUpperCase(),b[axis],v=>direct([a,{...b,[axis]:v}]),unit,
        disabled||!!helper.lengthLocked,-Infinity))}
    </>
    summary = 'ΔX '+length(line.dx)+' · ΔY '+length(line.dy)
  } else if (['box','ground','collider','ellipse'].includes(kind)) {
    const box = boxMeasures(a,b), ellipse = kind==='ellipse'
    const sx = Math.sign(b.x-a.x)||1, sy = Math.sign(b.y-a.y)||1
    fields = <>
      {field(ellipse?'Radius X':'Width',box.width,w=>direct([a,{...b,x:a.x+sx*w}]))}
      {field(ellipse?'Radius Y':'Height',box.height,h=>direct([a,{...b,y:a.y+sy*h}]))}
      {field('Area',box.area*(ellipse?Math.PI:1),v=>direct([a,setBoxArea(a,b,v/(ellipse?Math.PI:1),hold)]),unit+'²')}
      <label className="grid gap-1">Hold for area
        <SelectControl value={hold} onChange={e=>setHold(e.target.value as BoxConstraint)}>
          <option value="ratio">Aspect ratio</option><option value="width">Width</option><option value="height">Height</option>
        </SelectControl>
      </label>
    </>
    const h = ((box.width-box.height)/(box.width+box.height))**2
    summary = ellipse ? box.area && 'Perimeter ≈ '+length(Math.PI*(box.width+box.height)*(1+3*h/(10+Math.sqrt(4-3*h)))) :
      'Perimeter '+length(box.perimeter)+' · Diagonal '+length(box.diagonal)
  } else if (['circle','radius','diameter','polygon'].includes(kind)) {
    const circle = circleMeasures(a,b)
    const ring = kind==='polygon' && boundaryMeasures(helperVertices(helper),true)
    fields = <>
      {field('Radius',circle.radius,v=>direct([a,setCircleMeasure(a,b,'radius',v)]))}
      {ring ? field('Sides',helper.sides??6,sides=>state.update(id,{sides}),'',disabled,3,64) : <>
        {field('Diameter',circle.diameter,v=>direct([a,setCircleMeasure(a,b,'diameter',v)]))}
        {field('Area',circle.area,v=>direct([a,setCircleMeasure(a,b,'area',v)]),unit+'²')}
      </>}
    </>
    summary = ring ? 'Area '+area(ring.area)+' · Perimeter '+length(ring.length??0) : 'Circumference '+length(circle.circumference)
  } else if (kind==='triangle') {
    const tri = triangleMeasures(a,b,c)
    fields = <>
      {field('Area',tri.area??0,v=>direct([a,b,setTriangleArea(a,b,c,v)]),unit+'²',disabled||!tri.area)}
      {field('Height',tri.height??0,v=>direct([a,b,setTriangleArea(a,b,c,tri.base*v/2)]),unit,disabled||!tri.area)}
      {field('Base',tri.base,v=>direct([...setLineMeasures(a,b,{length:v},'start'),c]))}
      {!close && helper.points.map((p,i)=>(['x','y'] as const).map(axis=>field('Vertex '+(i+1)+' '+axis.toUpperCase(),p[axis],
        v=>direct(helper.points.map((pt,j)=>i===j?{...pt,[axis]:v}:pt)),unit,disabled,-Infinity)))}
    </>
    summary = tri.area ? 'Perimeter '+length(tri.perimeter??0)+' · '+tri.angles.map(v=>num(v??0)+'°').join(' / ') : 'Choose a non-collinear triangle.'
  } else if (kind==='angle') {
    const degrees = helperAngle(a,b,c)
    if (degrees === null) return <p>Set both angle arms first.</p>
    fields = field('Angle',degrees,v=>{
      const sign = Math.sign((a.x-b.x)*(c.y-b.y)-(a.y-b.y)*(c.x-b.x))||1
      direct([a,b,setLineMeasures(b,c,{angle:lineMeasures(b,a).angle+v*sign},'start')[1]])
    },'°',disabled,0,180)
    summary = num(degrees*Math.PI/180)+' radians'
  } else return null
  return <section aria-label="Measurements" className="min-w-0 grid gap-2 text-xs">
    <div className="grid gap-2" style={{gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,132px),1fr))'}}>{fields}</div>
    <p>{summary}</p>{error && <p role="alert" className="text-amber-300">{error}</p>}
  </section>
}
