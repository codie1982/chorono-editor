'use client'
import { useState } from 'react'
import type { Layer } from '@/lib/types'
import type { ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { fromModelMeters, toModelMeters } from '@/lib/model3d/measurement/modelMeasurement'
import { spline2DTo3D, type Curve3D } from '@/lib/model3d/modeling/spline/spline3dSource'
import { squareProfile, latheProfile, straightPath } from '@/lib/model3d/modeling/spline/splineGeneratorSettings'
import { nativeShapeProfileSnapshot } from '@/lib/model3d/modeling/creation/nativeShapeSnapshot'
import { nativeShapeCurve, type NativeShapeObject } from '@/lib/model3d/modeling/creation/nativeShapeSource'
import { ModelNumber } from './ModelNumber'

const button = 'min-h-7 rounded border border-slate-600 px-2 hover:bg-slate-700 disabled:opacity-40'
/** Native coordinate controls over portable curve snapshots. Source endpoints
 * are edited together at segment joins, preserving exact connectivity. 2D import
 * is an explicit snapshot with px→m scale/Y flip/plane, never a live dependency.
 * All changes enter the owning modifier's existing exclusive preview lease. */
export function ModelCurveSourceControls({ kind, settings, sources = [], nativeShapes = [], measure, onChange }: {
  kind: string; settings: Readonly<Record<string, unknown>>; sources?: readonly Layer[]; nativeShapes?: readonly NativeShapeObject[]; measure: ModelMeasurementSettings; onChange(patch: Readonly<Record<string, unknown>>): void
}) {
  const [scale, setScale] = useState(.01), [plane, setPlane] = useState<'xy' | 'xz' | 'yz'>('xy'), [error, setError] = useState('')
  const profile = settings.profile as Curve3D[] | undefined, path = settings.path as Curve3D | undefined
  const setCurve = (field: 'profile' | 'path', index: number, curve: Curve3D) => onChange(field === 'path' ? { path: curve } : { profile: profile!.map((p, i) => i === index ? curve : p) })
  const editControl = (field: 'profile' | 'path', index: number, curve: Curve3D, segmentIndex: number, pointIndex: number, axis: 'x' | 'y' | 'z', value: number) => {
    const segments = curve.segments.map(s => ({ ...s, controls: s.controls.map(p => ({ ...p })) })), segment = segments[segmentIndex]
    segment.controls[pointIndex][axis] = toModelMeters(value, measure)
    if (pointIndex === 0 && (segmentIndex || curve.closed)) segments[(segmentIndex + segments.length - 1) % segments.length].controls.at(-1)![axis] = segment.controls[pointIndex][axis]
    if (pointIndex === segment.controls.length - 1 && (segmentIndex < segments.length - 1 || curve.closed)) segments[(segmentIndex + 1) % segments.length].controls[0][axis] = segment.controls[pointIndex][axis]
    setCurve(field, index, { ...curve, segments })
  }
  const renderCurve = (curve: Curve3D, index: number, field: 'profile' | 'path') => <details key={`${field}:${index}`} className="rounded border border-slate-600 p-2">
    <summary className="cursor-pointer">{field === 'profile' ? 'Profile' : 'Path'} {index + 1} · {curve.closed ? 'closed' : 'open'} · {curve.segments.length} segments</summary>
    {curve.segments.map((segment, si) => <details key={segment.id} className="mt-2 border-t border-slate-700 pt-2"><summary className="cursor-pointer">Segment {si + 1} · {segment.controls.length === 2 ? 'Line' : segment.controls.length === 3 ? 'Quadratic' : 'Cubic'}</summary>
      {segment.controls.map((p, pi) => <div key={pi} className="mt-2 space-y-1"><p className="text-slate-400">{pi === 0 ? 'Start' : pi === segment.controls.length - 1 ? 'End' : `Handle ${pi}`}</p>
        {(['x', 'y', 'z'] as const).filter(axis => field === 'path' || axis !== 'z').map(axis => <ModelNumber key={axis} label={`${field} ${index + 1} segment ${si + 1} point ${pi + 1} ${axis.toUpperCase()} (${measure.unit})`}
          value={fromModelMeters(p[axis], measure)} onChange={value => editControl(field, index, curve, si, pi, axis, value)} />)}
      </div>)}
    </details>)}
  </details>
  return <div className="space-y-2" aria-label="Spline source controls">
    <p className="text-slate-400">{kind === 'lathe' ? 'Lathe rotates around the Y axis. Use a profile with nonnegative X coordinates.' : profile ? 'Profile XY · generated surface replaces the incoming mesh. Nested closed contours make holes. Apply UV and face materials after the generator.' : 'Path in gizmo-local metres · source longitudinal axis Z.'}</p>
    {profile && <><button type="button" className={button} onClick={() => onChange({ profile: structuredClone(kind === 'lathe' ? latheProfile : squareProfile) })}>Reset profile</button>{profile.map((c, i) => renderCurve(c, i, 'profile'))}</>}
    {path && <><div className="flex gap-2"><button type="button" className={button} onClick={() => onChange({ path: structuredClone(straightPath) })}>Straight path</button>
      <button type="button" className={button} onClick={() => onChange({ path: { version: 1, id: 'path', closed: false, segments: [{ id: 's0', controls: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 2 }, { x: 2, y: 0, z: 2 }] }] } })}>Curved path</button></div>{renderCurve(path, 0, 'path')}</>}
    <ModelNumber label={`Curve tolerance (${measure.unit})`} value={fromModelMeters(settings.tolerance as number, measure)} onChange={value => onChange({ tolerance: toModelMeters(value, measure) })} />
    {!!nativeShapes.length && <label className="block">Snapshot a native Shape<select aria-label="Import native Shape" value="" className="block max-w-full bg-slate-800" onChange={event => {
      const shape = nativeShapes.find(o => o.id === event.target.value)
      if (shape) { try { onChange(profile ? nativeShapeProfileSnapshot(shape, settings.tolerance as number) : { path: nativeShapeCurve(shape) }); setError('') } catch (error) { setError(error instanceof Error ? error.message : String(error)) } }
    }}><option value="" disabled>Choose Shape local curve…</option>{nativeShapes.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select><p className="text-slate-400">Local XY metres; Shape placement is not baked. This is an independent snapshot.</p></label>}
    {!!nativeShapes.length && error && <p role="alert">{error}</p>}
    {!!sources.length && <details className="space-y-2"><summary className="cursor-pointer">Snapshot a 2D spline</summary><p>Local source controls only. Y flips up; layer transforms and animation remain in 2D.</p>
      <ModelNumber label="Metres per 2D pixel" value={scale} onChange={setScale} />
      {path && <label>Path plane<select aria-label="2D path plane" className="bg-slate-800" value={plane} onChange={event => setPlane(event.target.value as typeof plane)}>{['xy', 'xz', 'yz'].map(value => <option key={value}>{value}</option>)}</select></label>}
      {(['profile', 'path'] as const).filter(field => field === 'profile' ? !!profile : !!path).map(field => <label key={field} className="block">Import {field}<select aria-label={`Import 2D ${field}`} className="block max-w-full bg-slate-800" value="" onChange={event => {
        try {
          const layer = sources.find(l => l.id === event.target.value)!, data = layer.spline!, contours = Object.keys(data.contours)
          if (field === 'path' && contours.length !== 1) throw new Error('Choose a single-contour2D path.')
          const curves = contours.map(id => spline2DTo3D(data, id, scale, field === 'profile' ? 'xy' : plane))
          onChange(field === 'profile' ? { profile: curves } : { path: curves[0] }); setError('')
        } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
      }}><option value="" disabled>Choose 2D spline…</option>{sources.map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}</select></label>)}
      {error && <p role="alert">{error}</p>}
    </details>}
  </div>
}
