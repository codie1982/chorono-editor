import { useEffect, useState } from 'react'
import type { Model3DData } from '@/lib/model3d/types'
import { updateNativeShape, type NativeShapeObject } from '@/lib/model3d/modeling/creation/nativeShapeSource'
import { fromModelMeters, toModelMeters, modelMeasurement } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelNumber } from '../ModelNumber'

/** Native static Shape properties use the same scene units and history boundary
 * as meshes. Parametric source is authoritative; sampled lines remain derived. */
export function ModelShapeInspector({ data, object, onChange }: { data: Model3DData; object: NativeShapeObject; onChange(data: Model3DData): void }) {
  const [name, setName] = useState(object.name); useEffect(() => setName(object.name), [object.id, object.name])
  const measure = modelMeasurement(data), change = (update: (o: NativeShapeObject) => NativeShapeObject) => onChange(updateNativeShape(data, object.id, update))
  return <section aria-label="Shape properties" className="space-y-3 text-xs"><h3 className="capitalize text-cyan-300">{object.kind} · curve</h3>
    <label>Name<input aria-label="Shape name" value={name} maxLength={80} className="ml-2 rounded bg-slate-800 px-2 py-1" onChange={e => setName(e.target.value)} onBlur={() => { if (name.trim() && name.trim() !== object.name) change(o => ({ ...o, name: name.trim() })) }} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
    {(['width', 'height'] as const).filter(k => object.kind !== 'circle' || k === 'width').map(k => <ModelNumber key={k} label={`Shape ${object.kind === 'circle' ? 'diameter' : k} (${measure.unit})`} value={fromModelMeters(object[k], measure)} min={fromModelMeters(.001, measure)} max={fromModelMeters(1000, measure)} onChange={value => change(o => ({ ...o, [k]: toModelMeters(value, measure), ...(o.kind === 'circle' ? { height: toModelMeters(value, measure) } : {}) }))} />)}
    {(['position', 'rotation'] as const).map(field => <fieldset key={field} className="space-y-1"><legend className="capitalize text-slate-400">{field}</legend>{(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={axis} label={`Shape ${field} ${axis.toUpperCase()}${field === 'position' ? ` (${measure.unit})` : ' (deg)'}`} value={field === 'position' ? fromModelMeters(object[field][axis], measure) : object[field][axis]} onChange={value => change(o => ({ ...o, [field]: { ...o[field], [axis]: field === 'position' ? toModelMeters(value, measure) : value } }))} />)}</fieldset>)}
    <ModelNumber label="Shape scale" value={object.scale} min={.001} max={1000} onChange={value => change(o => ({ ...o, scale: value }))} />
    <label className="flex justify-between">Stroke color<input type="color" aria-label="Shape color" value={object.color} onChange={e => change(o => ({ ...o, color: e.target.value }))} /></label>
    <p className="text-slate-400">Static curve. Snapshot into a mesh modifier profile or path to generate a surface.</p>
  </section>
}
