'use client'

import { useState } from 'react'
import { uvEdgeLoop, uvShortestEdgePath } from '@/lib/model3d/uv/uvEdgeSelection'
import type { UvComponentMode, UvTopology } from '@/lib/model3d/uv/uvTopology'
import type { UvEdgeEdit } from '@/lib/model3d/uv/modelUvChannels'
import type { useModelUvSelection } from './useModelUvSelection'
import styles from '../ModelTaskWorkspace.module.css'

/** Provide keyboard-accessible component selection for overlapping UVs and
 * share the same command state with the viewport and atlas pointers. */
export function ModelUvSelectionControls({ topology, selection, disabled, picking, onPicking, onEdgeEdit }: {
  topology: UvTopology
  selection: ReturnType<typeof useModelUvSelection>
  disabled: boolean
  picking: boolean
  onPicking?(): void
  onEdgeEdit(operation: UvEdgeEdit, ids: readonly string[]): void
}) {
  const { mode, atlas, sync, ids, select, changeMode, setSync } = selection
  const label = { point: 'points', edge: 'edges', face: 'faces', island: 'islands' }[mode]
  const [pathError, setPathError] = useState(false)
  const edges = mode === 'edge' ? atlas.filter(id => topology.edges.has(id)) : []
  const takePath = () => {
    const path = uvShortestEdgePath(topology, edges[0], edges[1])
    setPathError(!path.length)
    if (path.length) select('atlas', path)
  }
  const canCut = edges.some(id => !topology.cuts.has(id)) && edges.every(id => topology.edges.get(id)?.uses.length === 2)
  return <section aria-label="UV selection" className={styles.section}>
    <h3>UV Selection</h3>
    <label className={styles.field}>UV component
      <select value={mode} disabled={disabled} onChange={event => { setPathError(false); changeMode(event.target.value as UvComponentMode) }}>
        <option value="point">Point</option><option value="edge">Edge</option>
        <option value="face">Face</option><option value="island">Island</option>
      </select>
    </label>
    <label className="flex items-center gap-2"><input type="checkbox" checked={sync} disabled={disabled}
      onChange={event => setSync(event.target.checked)} />Sync UV selection</label>
    {onPicking && <button type="button" className={styles.listButton} aria-pressed={picking} disabled={disabled}
      onClick={onPicking}>{`Pick ${label} in viewport`}</button>}
    <label className={styles.field}>{mode === 'face' ? 'Projection faces' : `UV ${label}`}
      <select multiple size={4} value={Array.from(atlas)} disabled={disabled}
        onChange={event => { setPathError(false); select('atlas', Array.from(event.target.selectedOptions, option => option.value)) }}>
        {ids.map(id => <option key={id} value={id}>{id}{topology.cuts.has(id) ? ' · Cut' : topology.seams.has(id) ? ' · Seam' : ''}</option>)}
      </select>
    </label>
    <div role="status" className={styles.muted}>{atlas.length} {atlas.length === 1 ? label.slice(0, -1) : label} selected</div>
    {mode === 'edge' && <div className={styles.uvActions}>
      <button className={styles.listButton} type="button" disabled={disabled || edges.length !== 1}
        onClick={() => { setPathError(false); select('atlas', uvEdgeLoop(topology, edges[0])) }}>Edge loop</button>
      <button className={styles.listButton} type="button" disabled={disabled || edges.length !== 2} onClick={takePath}>Shortest edge path</button>
      {pathError && edges.length === 2 && <p role="alert">No path crosses the current UV boundaries.</p>}
      <button className={styles.listButton} type="button" disabled={disabled || !edges.some(id => !topology.seams.has(id))}
        onClick={() => onEdgeEdit('mark', edges)}>Mark Seam</button>
      <button className={styles.listButton} type="button" disabled={disabled || !edges.some(id => topology.seams.has(id))}
        onClick={() => onEdgeEdit('clear', edges)}>Clear Seam</button>
      <button className={styles.listButton} type="button" disabled={disabled || !canCut}
        title={canCut ? 'Split UV corner connections' : 'Cut UV requires two faces per edge'}
        onClick={() => onEdgeEdit('cut', edges)}>Cut UV</button>
    </div>}
  </section>
}
