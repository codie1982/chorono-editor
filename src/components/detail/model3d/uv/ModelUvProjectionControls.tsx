'use client'

import type { UvProjectionFace } from '@/lib/model3d/uv/uvProjection'
import type { useModelUvProjection } from './useModelUvProjection'
import styles from '../ModelTaskWorkspace.module.css'

/** Show the active channel's face scope and explicit preview lifecycle. The
 * multi-select also reaches faces whose UV outlines overlap in the atlas. */
export function ModelUvProjectionControls({ faces, projection, disabled, picking, onPicking }: {
  faces: readonly UvProjectionFace[]
  projection: ReturnType<typeof useModelUvProjection>
  disabled: boolean
  picking: boolean
  onPicking?(): void
}) {
  const { selected, options, onOptions, data, error, select, preview, apply, cancel } = projection
  const locked = disabled || !!data
  return <div className={styles.section}>
    <h3>UV Projection</h3>
    {onPicking && <button type="button" className={styles.listButton} aria-pressed={picking} disabled={locked}
      onClick={onPicking}>Pick faces in viewport</button>}
    <label className={styles.field}>Projection faces
      <select multiple size={4} value={Array.from(selected)} disabled={locked}
        onChange={event => select(Array.from(event.target.selectedOptions, option => option.value))}>
        {faces.map(face => <option key={face.id} value={face.id}>{face.id}</option>)}
      </select>
    </label>
    <label className={styles.field}>Projection
      <select value={options.kind} disabled={locked} onChange={event => onOptions(event.target.value === 'box'
        ? { kind: 'box' } : { kind: 'planar', axis: 'auto' })}>
        <option value="planar">Planar</option><option value="box">Box</option>
      </select>
    </label>
    {options.kind === 'planar' && <label className={styles.field}>Planar axis
      <select value={options.axis} disabled={locked}
        onChange={event => onOptions({ kind: 'planar', axis: event.target.value as typeof options.axis })}>
        <option value="auto">Auto</option><option value="x">Local X</option><option value="y">Local Y</option><option value="z">Local Z</option>
      </select>
    </label>}
    <div role="status" className={styles.muted}>{data ? 'Projection preview · ' : ''}{selected.size} selected</div>
    {error && <p role="alert">{error}</p>}
    <div className={styles.uvActions}>
      {data ? <>
        <button type="button" className={styles.primary} onClick={apply}>Apply projection</button>
        <button type="button" className={styles.listButton} onClick={cancel}>Cancel projection</button>
      </> : <button type="button" className={styles.primary} disabled={locked || !selected.size} onClick={preview}>Preview projection</button>}
    </div>
  </div>
}
