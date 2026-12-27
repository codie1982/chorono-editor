import type { MenuItem, MenuSubmenuItem } from '@/components/ui/ContextMenu'
import type { ModelTreeVisibility } from '@/lib/model3d/inspection/modelSceneTree'

export interface ModelSceneMenuOptions {
  selectionCount: number; selectableCount: number; removableCount: number
  isolationActive: boolean; sourceDisabled: boolean; visibility?: ModelTreeVisibility
  onSelectAll(): void; onClearSelection(): void; onToggleIsolation(): void; onDelete(): void
  /** Provided only for a concrete object row in Scene Explorer. */
  onRename?(): void
  /** Edit eligibility is evaluated against the menu's captured selection. */
  editModeReason?: string
  editing?: boolean
  onEditMode?(): void
  material?: {
    implicit: boolean
    reason?: string
    onCreateAndAssign(): void
    onAssign(): void
    onEdit(): void
  }
  duplicateReason?: string
  onDuplicate?(): void
  onCloneOptions?(): void
  onReferenceClone?(): void
  referenceCloneReason?: string
  onMirror?(): void
  mirrorReason?: string
  onArray?(): void
  onLineClone?(): void
  arrayReason?: string
  deleteReason?: string
  view?: MenuSubmenuItem
  onToggleFlag(flag: 'visible' | 'frozen' | 'renderable', value: boolean): void
}

/** Shared 3D object menu for viewport and Explorer. Labels describe the
 * effective selection captured when the menu opens; source actions are disabled
 * when the draft is stale or a selected imported node is not removable. */
export function buildModelSceneContextMenu(options: ModelSceneMenuOptions): MenuItem[] {
  const { selectionCount, selectableCount, removableCount, isolationActive, sourceDisabled, visibility } = options
  const material = options.material
  const items: MenuItem[] = [
    ...(options.onRename ? [{ kind: 'action' as const, label: 'Rename', disabled: sourceDisabled, onSelect: options.onRename }, { kind: 'separator' as const }] : []),
    { kind: 'action', label: options.editing ? 'Exit Edit Mode' : 'Edit Mesh', disabled: sourceDisabled || !options.onEditMode || !options.editing && !!options.editModeReason,
      disabledReason: !options.onEditMode ? 'Edit Mesh is unavailable here.' : options.editing ? undefined : options.editModeReason,
      onSelect: () => options.onEditMode?.() },
    ...(material ? material.implicit ? [
      { kind: 'action' as const, label: 'Create & Assign Material', disabled: sourceDisabled || !!material.reason,
        disabledReason: material.reason, onSelect: material.onCreateAndAssign },
    ] : [
      { kind: 'action' as const, label: 'Assign Material…', disabled: sourceDisabled || !!material.reason,
        disabledReason: material.reason, onSelect: material.onAssign },
      { kind: 'action' as const, label: 'Edit Material', disabled: sourceDisabled || !!material.reason,
        disabledReason: material.reason, onSelect: material.onEdit },
    ] : []),
    { kind: 'separator' },
    ...(options.view ? [options.view] : []),
    ...(options.onDuplicate ? [{ kind: 'action' as const, label: 'Clone', shortcut: '⌘D', disabled: sourceDisabled || !!options.duplicateReason,
      disabledReason: options.duplicateReason, onSelect: options.onDuplicate }] : []),
    ...(options.onCloneOptions ? [{ kind: 'action' as const, label: 'Clone options…', shortcut: '⇧⌘D', disabled: sourceDisabled || !!options.duplicateReason,
      disabledReason: options.duplicateReason, onSelect: options.onCloneOptions }] : []),
    ...(options.onReferenceClone ? [{ kind: 'action' as const, label: 'Reference Clone', disabled: sourceDisabled || !!options.referenceCloneReason,
      disabledReason: options.referenceCloneReason, onSelect: options.onReferenceClone }] : []),
    ...(options.onLineClone ? [{ kind: 'action' as const, label: 'Line Clone…', disabled: sourceDisabled || !!options.arrayReason,
      disabledReason: options.arrayReason, onSelect: options.onLineClone }] : []),
    ...(options.onArray ? [{ kind: 'action' as const, label: 'Array…', disabled: sourceDisabled || !!options.arrayReason,
      disabledReason: options.arrayReason, onSelect: options.onArray }] : []),
    ...(options.onMirror ? [{ kind: 'action' as const, label: 'Mirror…', disabled: sourceDisabled || !!options.mirrorReason,
      disabledReason: options.mirrorReason, onSelect: options.onMirror }] : []),
    { kind: 'action', label: 'Select all scene objects', shortcut: '⌘A', disabled: selectableCount === 0, onSelect: options.onSelectAll },
    { kind: 'action', label: 'Clear selection', disabled: selectionCount === 0, onSelect: options.onClearSelection },
    { kind: 'action', label: isolationActive ? 'Exit isolation' : 'Isolate selection', disabled: !isolationActive && selectionCount === 0, onSelect: options.onToggleIsolation },
  ]
  if (visibility) items.push(
    { kind: 'separator' },
    { kind: 'action', label: visibility.visible ? 'Hide in viewport' : 'Show in viewport', disabled: sourceDisabled,
      onSelect: () => options.onToggleFlag('visible', !visibility.visible) },
    { kind: 'action', label: visibility.frozen ? 'Unfreeze object' : 'Freeze object', disabled: sourceDisabled,
      onSelect: () => options.onToggleFlag('frozen', !visibility.frozen) },
    { kind: 'action', label: visibility.renderable === false ? 'Include in render' : 'Exclude from render', disabled: sourceDisabled,
      onSelect: () => options.onToggleFlag('renderable', visibility.renderable === false) },
  )
  items.push({ kind: 'separator' }, {
    kind: 'action', label: removableCount === 0 ? 'Delete selected'
      : removableCount === selectionCount ? `Delete selected (${removableCount})` : `Delete removable objects (${removableCount})`,
    shortcut: 'Del', disabled: sourceDisabled || removableCount === 0 || !!options.deleteReason,
    disabledReason: sourceDisabled ? 'The 3D source changed while this editor was open.'
      : options.deleteReason ?? (removableCount === 0 ? 'The primary imported asset and its inner nodes cannot be deleted here.' : undefined),
    onSelect: options.onDelete,
  })
  return items
}
