'use client'

import type { PolyEditSelection, PolySelectionMode } from '@/lib/model3d/modeling/poly/editSelection'
import type { ReactNode } from 'react'
import DropdownButton, { type ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { ModelMeshModeButtons } from './ModelMeshModeButtons'
import styles from './ModelViewport.module.css'

export interface ModelingContextControls {
  activeObject?: string
  editingLocked?: boolean
  meshSections?: readonly ToolbarMenuSection[]
  unavailable?: string
  onEdit(editing: boolean): void
  onSelectComponent(mode: PolySelectionMode): void
  duplicateReason?: string
  onDuplicate?(): void
  onCloneOptions?(): void
  onRepeatBatch?(): void
  onCopyDrag?(offset:import('@/lib/model3d/content/types').ModelVector,mode:'copy'|'reference'):void
  referenceCloneReason?: string
  onReferenceClone?(): void
  mirrorReason?: string
  onMirror?(settings: import('@/lib/model3d/modeling/object-tools/modelObjectMirror').ModelObjectMirrorSettings, basis: import('@/lib/model3d/types').Model3DData): boolean
  arrayReason?: string
  arrayObjectIds?: readonly string[]
  onArray?(settings: Readonly<Record<string, unknown>>, basis: import('@/lib/model3d/types').Model3DData): boolean
}

/** Expose the shared Modeling context inside the pane using the same edit
 * session as the scene menu and Inspector. Context controls change selection;
 * Duplicate delegates its single source command to the owning detail editor. */
export function ModelingViewportControls({ context, selection, viewName, children }: {
  context: ModelingContextControls; selection?: PolyEditSelection; viewName: string; children?: ReactNode
}) {
  return <div className={styles.modelingContext} role="group" aria-label="Modeling context">
    <div className={styles.modelingModeGroup}>
      {(selection || !context.unavailable) && <select aria-label="Modeling mode" title={context.unavailable ?? 'Modeling mode'} className={styles.modelingMode}
        disabled={context.editingLocked} value={selection ? 'mesh' : 'object'} onChange={event => context.onEdit(event.target.value === 'mesh')}>
        <option value="object">Object Mode</option>
        <option value="mesh" disabled={!!context.unavailable}>Edit Mesh</option>
      </select>}
      <span className={styles.modelingViewName} aria-label="Current viewport view" title={viewName}>{viewName}</span>
    </div>
    {selection && <ModelMeshModeButtons mode={selection.mode} onMode={context.onSelectComponent} disabled={context.editingLocked}
      className={styles.modelingComponentGroup} label="Mesh components" />}
    {!!context.meshSections?.length && <div className={styles.modelingMeshMenu}>
      <DropdownButton label="Mesh Tools" appearance="desktop-menu" sections={context.meshSections} disabled={context.editingLocked} />
    </div>}
    {context.activeObject && <span className={styles.modelingObjectName} aria-label="Active object" title={context.activeObject}>{context.activeObject}</span>}
    {!selection && children}
  </div>
}
