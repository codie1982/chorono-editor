'use client'

import { useState } from 'react'
import { uvEdgeLoop, uvShortestEdgePath } from '@/lib/model3d/uv/uvEdgeSelection'
import type { UvComponentMode, UvTopology } from '@/lib/model3d/uv/uvTopology'
import type { UvEdgeEdit } from '@/lib/model3d/uv/modelUvChannels'
import type { useModelUvSelection } from './useModelUvSelection'
import { ModelUvAction } from './ModelUvAction'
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
  const { mode, active, atlas, sync, select, changeMode, disableMode, setSync } = selection
  const label = { point: 'points', edge: 'edges', face: 'faces', island: 'islands' }[mode]
  const [pathError, setPathError] = useState(false)
  const [lookupIds, setLookupIds] = useState('')
  const [lookupError, setLookupError] = useState('')
  const componentExists = mode === 'point' ? topology.points : mode === 'edge' ? topology.edges : mode === 'island' ? topology.islands : topology.faces
  const choose = () => {
    const ids = Array.from(new Set(lookupIds.trim().split(/[ ,]+/).filter(Boolean)))
    const invalid = ids.find(id => !componentExists.has(id))
    setLookupError(invalid ? `Unknown UV component ${invalid}.` : '')
    if (!invalid) select('atlas', ids)
  }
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
      <select value={active ? mode : 'none'} disabled={disabled} onChange={event => {
        setPathError(false)
        const next = event.target.value
        if (next === 'none') disableMode()
        else changeMode(next as UvComponentMode)
      }}>
        <option value="none">None</option>
        <option value="point">Point</option><option value="edge">Edge</option>
        <option value="face">Face</option><option value="island">Island</option>
      </select>
    </label>
    <label className="flex items-center gap-2"><input type="checkbox" checked={sync} disabled={disabled}
      onChange={event => setSync(event.target.checked)} />Sync UV selection</label>
    {onPicking && <ModelUvAction label={`Pick ${label} in viewport`} icon="select"
      hint="Pick UV components directly on the model surface." aria-pressed={active && picking} disabled={disabled || !active} onClick={onPicking} />}
    <div role="status" className={styles.muted} data-uv-selection-info="">
      {!active ? 'UV component selection off' : atlas.length === 1 && mode === 'face' ? `Face ID ${atlas[0]}`
        : `${atlas.length} ${atlas.length === 1 ? label.slice(0, -1) : label} selected`}
      {atlas.length === 1 && mode === 'edge' && (topology.cuts.has(atlas[0]) ? ' · Cut' : topology.seams.has(atlas[0]) ? ' · Seam' : '')}
    </div>
    {active && <details>
      <summary className={styles.muted}>Select by ID</summary>
      <form className={styles.uvControls} onSubmit={event => { event.preventDefault(); if (!disabled) choose() }}>
        <label className={styles.field}>UV component IDs
          <input value={lookupIds} placeholder="For example, f0 f1" spellCheck={false} disabled={disabled}
            onChange={event => { setLookupIds(event.target.value); setLookupError('') }} />
        </label>
        <ModelUvAction type="submit" label="Select UV components by ID" icon="select" hint="Replace selection using matching component IDs." disabled={disabled} />
        {lookupError && <p role="alert">{lookupError}</p>}
      </form>
    </details>}
    {active && mode === 'edge' && <div className={styles.uvActions}>
      <ModelUvAction icon="refresh" label="Edge loop" hint="Select the connected edge loop." disabled={disabled || edges.length !== 1}
        onClick={() => { setPathError(false); select('atlas', uvEdgeLoop(topology, edges[0])) }} />
      <ModelUvAction icon="edge" label="Shortest edge path" hint="Select the shortest UV edge path." disabled={disabled || edges.length !== 2} onClick={takePath} />
      {pathError && edges.length === 2 && <p role="alert">No path crosses the current UV boundaries.</p>}
      <ModelUvAction icon="edge" label="Mark Seam" hint="Mark seams for future unwrap operations."
        disabled={disabled || !edges.some(id => !topology.seams.has(id))} onClick={() => onEdgeEdit('mark', edges)} />
      <ModelUvAction icon="clearSelection" label="Clear Seam" hint="Clear the seam marker at the selected edges."
        disabled={disabled || !edges.some(id => topology.seams.has(id))} onClick={() => onEdgeEdit('clear', edges)} />
      <ModelUvAction icon="cut" label="Cut UV" hint="Split UV corner connections at the selected two-sided edges."
        disabled={disabled || !canCut} onClick={() => onEdgeEdit('cut', edges)} />
    </div>}
  </section>
}
