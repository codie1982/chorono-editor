'use client'

import type { UvProjectionAxis, UvProjectionOptions } from '@/lib/model3d/uv/uvProjection'
import { uvGizmoSize, type UvProjectionSpace } from '@/lib/model3d/uv/uvProjectionFrame'
import { ModelNumber } from '../ModelNumber'
import type { useModelUvProjection } from './useModelUvProjection'
import styles from '../ModelTaskWorkspace.module.css'

const projectionDefaults = {
  planar: { kind: 'planar', axis: 'auto' },
  box: { kind: 'box' },
  cylinder: { kind: 'cylinder', axis: 'y' },
  sphere: { kind: 'sphere', axis: 'y' },
} as const satisfies Partial<Record<UvProjectionOptions['kind'], UvProjectionOptions>>

/** Configure the projection and its explicit preview lifecycle. */
export function ModelUvProjectionControls({ projection, disabled, calibrated }: {
  projection: ReturnType<typeof useModelUvProjection>
  disabled: boolean
  calibrated: boolean
}) {
  const { selected, options, onOptions, frame, onFrame, projectionPreview, blocked, error, preview, apply, cancel, canReproject, reproject, fit } = projection
  const locked = disabled || blocked
  const dimensions = uvGizmoSize(frame)
  const canSetPhysical = options.kind === 'planar' || options.kind === 'box' || options.kind === 'cylinder'
  return <div className={styles.section}>
    <h3>UV Projection</h3>
    <label className={styles.field}>Projection
      <select value={options.kind} disabled={locked}
        onChange={event => {
          const mapping = projectionDefaults[event.target.value as keyof typeof projectionDefaults]
          if (!mapping) return
          onFrame(mapping.kind === 'sphere' ? { ...frame, physicalSize: undefined } : frame,
            mapping.kind === 'planar' && frame.space === 'gizmo' ? { ...mapping, axis: 'z' } : mapping)
        }}>
        <option value="planar">Planar</option><option value="box">Box</option>
        <option value="cylinder">Cylinder</option><option value="sphere">Sphere</option>
      </select>
    </label>
    <label className={styles.field}>Projection space
      <select value={frame.space} disabled={locked} onChange={event => {
        const space = event.target.value as UvProjectionSpace
        onFrame({ ...frame, space }, space === 'gizmo' && options.kind === 'planar' && options.axis === 'auto'
          ? { ...options, axis: 'z' } : options)
      }}>
        <option value="local">Local</option><option value="world">World</option><option value="gizmo">Gizmo</option>
      </select>
    </label>
    {'axis' in options && <label className={styles.field}>{options.kind === 'planar' ? 'Planar axis' : 'Projection axis'}
      <select value={options.axis} disabled={locked} onChange={event => {
        const axis = event.target.value
        onOptions(axis === 'auto' ? projectionDefaults.planar : { ...options, axis: axis as UvProjectionAxis })
      }}>
        {options.kind === 'planar' && (frame.space !== 'gizmo' || options.axis === 'auto') && <option value="auto">Auto</option>}
        <option value="x">{frame.space === 'local' ? 'Local X' : 'X'}</option>
        <option value="y">{frame.space === 'local' ? 'Local Y' : 'Y'}</option>
        <option value="z">{frame.space === 'local' ? 'Local Z' : 'Z'}</option>
      </select>
    </label>}
    {options.kind === 'cylinder' && <label className="flex items-center gap-2">
      <input type="checkbox" checked={options.caps ?? true} disabled={locked}
        onChange={event => onOptions({ ...options, caps: event.target.checked })} /> Cap
    </label>}
    {frame.space === 'gizmo' && <details open>
      <summary className={styles.muted}>Projection gizmo</summary>
      {(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={`gizmo-origin-${axis}`}
        label={`Gizmo origin ${axis.toUpperCase()}`} value={frame.origin[axis]} step={.01} disabled={locked} min={-1e6} max={1e6}
        onChange={value => onFrame({ ...frame, origin: { ...frame.origin, [axis]: value } })} />)}
      {(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={`gizmo-rotation-${axis}`}
        label={`Gizmo rotation ${axis.toUpperCase()}`} value={frame.rotation[axis]} step={1} disabled={locked} min={-360} max={360}
        onChange={value => onFrame({ ...frame, rotation: { ...frame.rotation, [axis]: value } })} />)}
      <ModelNumber label="Gizmo size" value={frame.size} step={.01} disabled={locked} min={.001} max={1e6}
        onChange={size => onFrame({ ...frame, size, dimensions: undefined })} />
      <div className={styles.uvActions}>
        <button type="button" className={styles.listButton} disabled={locked || !selected.size || !!frame.physicalSize} onClick={() => fit()}>Fit</button>
        <button type="button" className={styles.listButton} disabled={locked || !selected.size} onClick={() => fit(true)}>Center</button>
      </div>
      {(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={axis} label={`Gizmo length ${axis.toUpperCase()}`} unit="m"
        value={dimensions[axis]} step={.01} disabled={locked} min={.001} max={1e6}
        onChange={value => onFrame({ ...frame, dimensions: { ...dimensions, [axis]: value } })} />)}
    </details>}
    <details>
      <summary className={styles.muted}>Texture scale and offset</summary>
      {([0, 1] as const).map(axis => {
        const label = axis ? 'V' : 'U'
        const pair = (values: readonly [number, number], value: number): readonly [number, number] => axis ? [values[0], value] : [value, values[1]]
        return <div key={axis} className={styles.uvActions}>
          <ModelNumber label={`${label} Tiling`} value={frame.tile?.[axis] ?? 1} min={.001} max={4096} step={.1} disabled={locked}
            onChange={value => onFrame({ ...frame, tile: pair(frame.tile ?? [1, 1], value) })} />
          <ModelNumber label={`${label} Offset`} value={frame.offset?.[axis] ?? 0} min={-4096} max={4096} step={.1} disabled={locked}
            onChange={value => onFrame({ ...frame, offset: pair(frame.offset ?? [0, 0], value) })} />
          {frame.physicalSize && <ModelNumber label={`${label} Physical repeat size`} unit="m" value={frame.physicalSize[axis]}
            min={.001} max={1e6} step={.01} disabled={locked}
            onChange={value => onFrame({ ...frame, physicalSize: pair(frame.physicalSize!, value) })} />}
        </div>
      })}
      {canSetPhysical && <label className="flex items-center gap-2">
        <input type="checkbox" checked={!!frame.physicalSize} disabled={locked || !calibrated}
          title={calibrated ? 'Set the size of one texture repeat in metres' : 'Calibrate this model before using physical texture dimensions'}
          onChange={event => onFrame({ ...frame, physicalSize: event.target.checked ? [1, 1] : undefined })} />
        Real-world size
      </label>}
    </details>
    <label className="flex items-center gap-2"><input type="checkbox" checked={!!frame.aspect} disabled={locked}
      onChange={event => onFrame({ ...frame, aspect: event.target.checked ? [1024, 1024] : undefined })} />Correct texture aspect</label>
    {frame.aspect && <div className={styles.uvActions}>
      <ModelNumber label="Texture width" value={frame.aspect[0]} step={1} disabled={locked} min={1} max={32768}
        onChange={value => onFrame({ ...frame, aspect: [Math.round(value), frame.aspect![1]] })} />
      <ModelNumber label="Texture height" value={frame.aspect[1]} step={1} disabled={locked} min={1} max={32768}
        onChange={value => onFrame({ ...frame, aspect: [frame.aspect![0], Math.round(value)] })} />
    </div>}
    <div role="status" className={styles.muted}>{projectionPreview ? 'Projection preview · ' : ''}{selected.size} {selected.size === 1 ? 'face' : 'faces'}</div>
    {error && <p role="alert">{error}</p>}
    <div className={styles.uvActions}>
      {projectionPreview ? <>
        <button type="button" className={styles.primary} onClick={apply}>Apply projection</button>
        <button type="button" className={styles.listButton} onClick={cancel}>Cancel projection</button>
      </> : <>
        <button type="button" className={styles.primary} disabled={locked || !selected.size} onClick={preview} aria-label="Preview projection">Project</button>
        {canReproject && <button type="button" className={styles.listButton} disabled={locked} onClick={reproject}>Reproject last</button>}
      </>}
    </div>
  </div>
}
