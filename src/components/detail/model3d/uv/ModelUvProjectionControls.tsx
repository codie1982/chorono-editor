'use client'

import type { UvProjectionAxis, UvProjectionOptions } from '@/lib/model3d/uv/uvProjection'
import type { UvProjectionSpace } from '@/lib/model3d/uv/uvProjectionFrame'
import { ModelNumber } from '../ModelNumber'
import type { useModelUvProjection } from './useModelUvProjection'
import styles from '../ModelTaskWorkspace.module.css'

const projectionDefaults = {
  planar: { kind: 'planar', axis: 'auto' },
  box: { kind: 'box' },
  cylinder: { kind: 'cylinder', axis: 'y' },
  sphere: { kind: 'sphere', axis: 'y' },
} as const satisfies Record<UvProjectionOptions['kind'], UvProjectionOptions>

/** Configure the projection and its explicit preview lifecycle. */
export function ModelUvProjectionControls({ projection, disabled }: {
  projection: ReturnType<typeof useModelUvProjection>
  disabled: boolean
}) {
  const { selected, options, onOptions, frame, onFrame, projectionPreview, blocked, error, preview, apply, cancel, canReproject, reproject } = projection
  const locked = disabled || projectionPreview || blocked
  return <div className={styles.section}>
    <h3>UV Projection</h3>
    <label className={styles.field}>Projection
      <select value={options.kind} disabled={locked}
        onChange={event => onOptions(projectionDefaults[event.target.value as UvProjectionOptions['kind']])}>
        <option value="planar">Planar</option><option value="box">Box</option>
        <option value="cylinder">Cylinder</option><option value="sphere">Sphere</option>
      </select>
    </label>
    <label className={styles.field}>Projection space
      <select value={frame.space} disabled={locked} onChange={event => onFrame({ ...frame, space: event.target.value as UvProjectionSpace })}>
        <option value="local">Local</option><option value="world">World</option><option value="gizmo">Gizmo</option>
      </select>
    </label>
    {options.kind !== 'box' && <label className={styles.field}>{options.kind === 'planar' ? 'Planar axis' : 'Projection axis'}
      <select value={options.axis} disabled={locked} onChange={event => {
        const axis = event.target.value
        onOptions(axis === 'auto' ? projectionDefaults.planar : { kind: options.kind, axis: axis as UvProjectionAxis })
      }}>
        {options.kind === 'planar' && <option value="auto">Auto</option>}
        <option value="x">{frame.space === 'local' ? 'Local X' : 'X'}</option>
        <option value="y">{frame.space === 'local' ? 'Local Y' : 'Y'}</option>
        <option value="z">{frame.space === 'local' ? 'Local Z' : 'Z'}</option>
      </select>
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
        onChange={size => onFrame({ ...frame, size })} />
    </details>}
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
        <button type="button" className={styles.primary} disabled={locked || !selected.size} onClick={preview}>Preview projection</button>
        {canReproject && <button type="button" className={styles.listButton} disabled={locked} onClick={reproject}>Reproject last</button>}
      </>}
    </div>
  </div>
}
