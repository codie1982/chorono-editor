import type { MenuItem, MenuSubmenuItem } from '@/components/ui/ContextMenu'
import { polySelectionStepActions, supportsPolySelectionStep, type PolyEditSelection, type PolySelectionMode,
  type PolySelectionStepAction } from '@/lib/model3d/modeling/poly/editSelection'
import { edgeSelectionActions, type EdgeSelectionAction } from '@/lib/model3d/modeling/poly/edgeSelection'
import { meshModeShortcuts } from '@/lib/model3d/modeling/poly/editModeShortcuts'
import { meshSelectAllLabels, meshSelectionActions, meshToolsForSelection, type MeshSelectionCommand, type MeshTool } from './modelMeshTools'

/** Build the menu for the current component selection. Geometry actions start
 * the Inspector's existing previews; border and element actions select groups. */
export function buildModelMeshContextMenu(selection: PolyEditSelection, options: {
  hasComponents: boolean
  view?: MenuSubmenuItem
  onTool(tool: MeshTool): void
  onSelectAll(): void
  onEdgePattern(action: EdgeSelectionAction): void
  onSelectionStep(action: PolySelectionStepAction): void
  onSelectionCommand(command: MeshSelectionCommand): void
  onClear(): void
  onMode(mode: PolySelectionMode): void
  onExit(): void
}): MenuItem[] {
  const items: MenuItem[] = meshToolsForSelection(selection).map(({ tool, label, disabled, hint }) => ({
    kind: 'action', label, disabled, disabledReason: disabled ? hint : undefined,
    onSelect: () => options.onTool(tool),
  }))
  if (selection.mode === 'edge') items.push(...edgeSelectionActions.map(({ id, label }) => ({
    kind: 'action' as const, label, disabled: !selection.ids.length,
    disabledReason: !selection.ids.length ? 'Select a starting edge.' : undefined,
    onSelect: () => options.onEdgePattern(id),
  })))
  if (selection.mode !== 'object') items.push(
    { kind: 'action', label: meshSelectAllLabels[selection.mode], shortcut: '⌘A', disabled: !options.hasComponents, onSelect: options.onSelectAll },
    { kind: 'action', label: 'Clear component selection', disabled: !selection.ids.length, onSelect: options.onClear },
    ...(supportsPolySelectionStep(selection.mode) ? polySelectionStepActions.map(({ id, label }) => ({
      kind: 'action' as const, label, disabled: !selection.ids.length, onSelect: () => options.onSelectionStep(id),
    })) : []),
    ...meshSelectionActions(selection.mode, !!selection.ids.length, options.hasComponents).map(({ id, label, disabled }) => ({
      kind: 'action' as const, label, disabled, onSelect: () => options.onSelectionCommand(id),
    })),
    { kind: 'separator' },
  )
  for (const { mode, label, key } of meshModeShortcuts) items.push({
    kind: 'action', label, shortcut: key, onSelect: () => options.onMode(mode),
  })
  items.push({ kind: 'separator' })
  if (options.view) items.push(options.view)
  items.push({ kind: 'action', label: 'Exit Edit Mode', onSelect: options.onExit })
  return items
}
