'use client'

import type { PolyEditSelection, PolySelectionMode } from '@/lib/model3d/modeling/poly/editSelection'
import type { ReactNode } from 'react'
import { meshModeShortcuts } from '@/lib/model3d/modeling/poly/editModeShortcuts'
import styles from './ModelViewport.module.css'

const componentIcons = {
  vertex: 'M3 13 8 3l5 10M3 13h10M8 3v.1M3 13v.1M13 13v.1',
  edge: 'M3 12 13 4M3 12v.1M13 4v.1',
  polygon: 'M3 3h10v10H3zM3 3l10 10',
  border: undefined,
  element: undefined,
}

export interface ModelingContextControls {
  activeObject?: string
  editingLocked?: boolean
  unavailable?: string
  onEdit(editing: boolean): void
  onSelectComponent(mode: PolySelectionMode): void
  duplicateReason?: string
  onDuplicate?(): void
  arrayObjectIds?: readonly string[]
  onArray?(settings: Readonly<Record<string, unknown>>): boolean
}

/** Expose the shared Modeling context inside the pane using the same edit
 * session as the scene menu and Inspector. Context controls change selection;
 * Duplicate delegates its single source command to the owning detail editor. */
export function ModelingViewportControls({ context, selection, viewName, children }: {
  context: ModelingContextControls; selection?: PolyEditSelection; viewName: string; children?: ReactNode
}) {
  return <div className={styles.modelingContext} role="group" aria-label="Modeling context">
    <div className={styles.modelingModeGroup}>
      <select aria-label="Modeling mode" title={context.unavailable ?? 'Modeling mode'} className={styles.modelingMode}
        disabled={context.editingLocked} value={selection ? 'mesh' : 'object'} onChange={event => context.onEdit(event.target.value === 'mesh')}>
        <option value="object">Object Mode</option>
        <option value="mesh" disabled={!!context.unavailable}>Edit Mesh</option>
      </select>
      <span className={styles.modelingViewName} aria-label="Current viewport view" title={viewName}>{viewName}</span>
    </div>
    {selection && <div className={styles.modelingComponentGroup} role="group" aria-label="Mesh components">
      {meshModeShortcuts.filter(({ mode }) => componentIcons[mode]).map(({ mode, label, key }) => <button key={mode} type="button"
        title={`${label} · ${key}`} aria-label={label} aria-keyshortcuts={key}
        disabled={context.editingLocked} aria-pressed={selection.mode === mode} onClick={() => context.onSelectComponent(mode)}>
        <svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round"><path d={componentIcons[mode]} /></svg>
        <span>{label}</span>
      </button>)}
    </div>}
    {context.activeObject && <span className={styles.modelingObjectName} aria-label="Active object" title={context.activeObject}>{context.activeObject}</span>}
    {!selection && context.onDuplicate && <button type="button" className={styles.modelingMode} title={context.duplicateReason ?? 'Duplicate selected native objects · ⌘D / Ctrl+D'}
      disabled={!!context.duplicateReason} onClick={context.onDuplicate}>Duplicate</button>}
    {!selection && children}
  </div>
}
