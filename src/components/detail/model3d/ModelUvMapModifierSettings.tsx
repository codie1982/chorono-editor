'use client'

import { useCallback, useEffect, useRef } from 'react'
import { fromModelMeters, toModelMeters, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import type { UvMapMapping, UvMapSettings } from '@/lib/model3d/modeling/stack/UvMapModifier'
import type { ModelUvChannel, UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { UvProjectionAxis, UvProjectionFace, UvProjectionOptions } from '@/lib/model3d/uv/uvProjection'
import { fitUvProjectionFrame, uvGizmoSize, type UvProjectionFrame } from '@/lib/model3d/uv/uvProjectionFrame'
import { ModelNumber } from './ModelNumber'
import styles from './ModelMeshInspector.module.css'

const choices = [
  ['planar', 'Planar'], ['cylinder', 'Cylindrical'], ['sphere', 'Spherical'], ['shrinkWrap', 'Shrink Wrap'],
  ['box', 'Box'], ['face', 'Face'], ['xyz', 'XYZ to UVW'],
] as const
const axes = ['x', 'y', 'z'] as const
const repetitions: UvPoint = [1, 1], zeroOffset: UvPoint = [0, 0], defaultPhysicalSize: UvPoint = [.1, .1]

export interface UvModifierGizmo {
  readonly id: string
  readonly frame: UvProjectionFrame
  readonly mapping: UvProjectionOptions
  update(frame: UvProjectionFrame): void
}

/** Construct the mapping record for a newly chosen method. Angular methods
 * start on the local Y axis; the prior frame remains in the modifier. */
function mappingFromKind(kind: UvMapMapping['kind']): UvMapMapping {
  if (kind === 'planar') return { kind, axis: 'auto' }
  if (kind === 'cylinder') return { kind, axis: 'y', caps: true }
  if (kind === 'sphere' || kind === 'shrinkWrap') return { kind, axis: 'y' }
  return { kind }
}

/** Edit only the UVW Map row at its input stage. Both numeric and viewport
 * input submit through the parent's shared Commit/Cancel preview lease. */
export function ModelUvMapModifierSettings({ id, settings, faces, channels, measure, capture, mode, onChange, onGizmoChange, allowXyz = false, allowPhysical = true }: {
  id: string; settings: UvMapSettings; faces: readonly UvProjectionFace[]; channels: readonly ModelUvChannel[]
  measure: ModelMeasurementSettings; capture?: UvMapSettings['scope']; mode: 'mapping' | 'gizmo'
  onChange(patch: Partial<UvMapSettings>): void
  onGizmoChange?(gizmo?: UvModifierGizmo): void
  allowXyz?: boolean
  allowPhysical?: boolean
}) {
  const { frame, mapping, scope } = settings
  const change = useRef(onChange)
  change.current = onChange
  const update = useCallback((frame: UvProjectionFrame) => change.current({ frame }), [])
  useEffect(() => {
    onGizmoChange?.(mode === 'gizmo' ? { id, frame, mapping: mapping.kind === 'xyz' ? { kind: 'box' } : mapping, update } : undefined)
  }, [id, frame, mapping, mode, onGizmoChange, update])
  useEffect(() => () => onGizmoChange?.(undefined), [onGizmoChange])
  const setFrame = (patch: Partial<UvProjectionFrame>) => onChange({ frame: { ...frame, ...patch } })
  const canUsePhysical = allowPhysical && ['planar', 'cylinder', 'box'].includes(mapping.kind)
  return mode === 'mapping' ? <>
    <label className={styles.row}>Mapping
      <select aria-label="UVW mapping" className={styles.select} value={mapping.kind} onChange={event => {
        const next = mappingFromKind(event.target.value as UvMapMapping['kind'])
        const physicalSize = allowPhysical && ['planar', 'cylinder', 'box'].includes(next.kind) ? frame.physicalSize : undefined
        onChange({ mapping: next, frame: { ...frame, physicalSize } })
      }}>
        {choices.map(([kind, label]) => <option key={kind} value={kind} disabled={kind === 'xyz' && !allowXyz}>{label}</option>)}
      </select>
    </label>
    {mapping.kind === 'xyz' ? <>
      <p className={styles.muted}>Rest-space 3D checker · 2D channels are unchanged.</p>
      <ModelNumber label="Checker cells per gizmo axis" value={mapping.cells ?? 8} integer min={1} max={128} step={1}
        onChange={cells => onChange({ mapping: { ...mapping, cells } })} />
    </> : null}
    <label className={styles.row}>{mapping.kind === 'xyz' ? 'Bake UV channel' : 'UV channel'}
      <select aria-label="UVW channel" className={styles.select} value={settings.channelId} onChange={event => onChange({ channelId: event.target.value })}>
        {channels.map(channel => <option key={channel.id} value={channel.id}>{channel.name}</option>)}
      </select>
    </label>
    {'axis' in mapping && <label className={styles.row}>Projection axis
      <select aria-label="UVW projection axis" className={styles.select} value={mapping.axis}
        onChange={event => {
          const axis = event.currentTarget.value
          onChange({ mapping: axis === 'auto' ? { kind: 'planar', axis } : { ...mapping, axis: axis as UvProjectionAxis } })
        }}>
        {mapping.kind === 'planar' && <option value="auto">Auto</option>}
        {axes.map(axis => <option key={axis} value={axis}>{axis.toUpperCase()}</option>)}
      </select>
    </label>}
    {mapping.kind === 'cylinder' && <label className={styles.row}>Cap
      <input type="checkbox" checked={mapping.caps ?? true} onChange={event => onChange({ mapping: { ...mapping, caps: event.target.checked } })} />
    </label>}
    <p>{scope ? `${scope.faceIds.length} captured faces` : 'All input faces'}</p>
    {capture && <div className={styles.actions}>
      <button type="button" className={styles.button} disabled={!capture.faceIds.length}
        onClick={() => onChange({ scope: capture })}>Capture selected faces</button>
      <button type="button" className={styles.button} disabled={!scope} onClick={() => onChange({ scope: undefined })}>Use all faces</button>
    </div>}
  </> : <>
    <button type="button" className={styles.button} onClick={() => {
      const selectedFaces = scope && new Set(scope.faceIds)
      onChange({ frame: fitUvProjectionFrame(selectedFaces ? faces.filter(face => selectedFaces.has(face.id)) : faces, frame) })
    }}>Fit projection gizmo</button>
    {(['origin', 'rotation', 'dimensions'] as const).map(group => <div key={group} className="space-y-1">
      <h4 className={styles.muted}>{group === 'origin' ? 'Position' : group === 'rotation' ? 'Rotation' : 'Dimensions'}</h4>
      {axes.map(axis => {
        const vector = group === 'dimensions' ? uvGizmoSize(frame) : frame[group]
        const degrees = group === 'rotation'
        const displayed = (value: number) => degrees ? value : fromModelMeters(value, measure)
        const setValue = (value: number) => setFrame({ [group]: { ...vector, [axis]: degrees ? value : toModelMeters(value, measure) } })
        return <ModelNumber key={axis} label={`Gizmo ${group} ${axis.toUpperCase()}`} value={displayed(vector[axis])}
          min={displayed(group === 'dimensions' ? .001 : degrees ? -360 : -1e6)}
          max={displayed(degrees ? 360 : 1e6)} unit={degrees ? 'deg' : measure.unit} step={degrees ? 1 : undefined} onChange={setValue} />
      })}
    </div>)}
    {(['tile', 'offset'] as const).flatMap(group => {
      const pair = frame[group] ?? (group === 'tile' ? repetitions : zeroOffset)
      return (['U', 'V'] as const).map((axis, i) => <ModelNumber key={`${group}-${axis}`} label={`${axis} ${group === 'tile' ? 'Tile' : 'Offset'}`}
        value={pair[i]} min={group === 'tile' ? .0001 : -4096} max={4096} step={.01}
        onChange={v => setFrame({ [group]: i === 0 ? [v, pair[1]] : [pair[0], v] })} />)
    })}
    {canUsePhysical && <label className={styles.row}>Physical repeat size
      <input type="checkbox" checked={!!frame.physicalSize} onChange={event => setFrame({ physicalSize: event.target.checked ? defaultPhysicalSize : undefined })} />
    </label>}
    {canUsePhysical && frame.physicalSize && (['U', 'V'] as const).map((axis, i) => {
      const pair = frame.physicalSize!
      return <ModelNumber key={axis} label={`${axis} distance per repeat`} value={fromModelMeters(pair[i], measure)}
        min={fromModelMeters(.0001, measure)} max={fromModelMeters(4096, measure)} unit={measure.unit}
        onChange={value => {
          const metres = toModelMeters(value, measure)
          setFrame({ physicalSize: i === 0 ? [metres, pair[1]] : [pair[0], metres] })
        }} />
    })}
  </>
}
