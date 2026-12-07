import type { MenuItem, MenuSubmenuItem } from '@/components/ui/ContextMenu'
import type { ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { polySelectionStepActions, supportsPolySelectionStep, type PolyEditSelection, type PolySelectionMode,
  type PolySelectionStepAction } from '@/lib/model3d/modeling/poly/editSelection'
import { edgeSelectionActions, type EdgeSelectionAction } from '@/lib/model3d/modeling/poly/edgeSelection'
import { meshModeShortcuts } from '@/lib/model3d/modeling/poly/editModeShortcuts'
import type { MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import { meshSelectAllLabels, meshSelectionActions, meshToolsForSelection, type MeshSelectionCommand, type MeshTool, type MeshElementAvailability } from './modelMeshTools'

interface CommandOptions {
  mesh: MeshSnapshot
  hasComponents: boolean
  elements?: MeshElementAvailability
  onTool(tool: MeshTool): void
  onSelectAll(): void
  onEdgePattern(action: EdgeSelectionAction): void
  onSelectionStep(action: PolySelectionStepAction): void
  onSelectionCommand(command: MeshSelectionCommand): void
  onClear(): void
}

/** Share the current mode's geometry and selection sections across viewport
 * and desktop menus. Actions target the same owning draft as the Inspector. */
export function modelMeshCommandSections(selection: PolyEditSelection, options: CommandOptions): ToolbarMenuSection[] {
  if (selection.mode === 'object') return []
  const geometry: ToolbarMenuSection['items'][number][] = [], selectionItems: ToolbarMenuSection['items'][number][] = []
  for (const { tool, label, disabled, hint, selectionOnly } of meshToolsForSelection(selection, options.mesh, options.elements)) {
    const items = selectionOnly ? selectionItems : geometry
    items.push({ id: tool, kind: 'action', label, disabled, disabledReason: disabled ? hint : undefined, onSelect: () => options.onTool(tool) })
  }
  if (selection.mode === 'edge') selectionItems.push(...edgeSelectionActions.map(({ id, label }) => ({
    kind: 'action' as const, label, disabled: !selection.ids.length,
    disabledReason: !selection.ids.length ? 'Select a starting edge.' : undefined,
    onSelect: () => options.onEdgePattern(id),
  })))
  selectionItems.push(
    { id: 'select-all', kind: 'action', label: meshSelectAllLabels[selection.mode], shortcut: '⌘A', disabled: !options.hasComponents, onSelect: options.onSelectAll },
    { id: 'clear-selection', kind: 'action', label: 'Clear component selection', disabled: !selection.ids.length, onSelect: options.onClear },
    ...(supportsPolySelectionStep(selection.mode) ? polySelectionStepActions.map(({ id, label }) => ({
      kind: 'action' as const, label, disabled: !selection.ids.length, onSelect: () => options.onSelectionStep(id),
    })) : []),
    ...meshSelectionActions(selection.mode, !!selection.ids.length, options.hasComponents).map(({ id, label, disabled }) => ({
      kind: 'action' as const, label, disabled, onSelect: () => options.onSelectionCommand(id),
    })),
  )
  return [...(geometry.length ? [{ label: 'Geometry', items: geometry }] : []), { label: 'Selection', items: selectionItems }]
}

/** Preserve context-menu mode switching and view actions around the shared
 * command sections. Separators group actions without adding a drill-down. */
export function buildModelMeshContextMenu(selection: PolyEditSelection, options: CommandOptions & {
  view?: MenuSubmenuItem
  onMode(mode: PolySelectionMode): void
  onExit(): void
  onEditMaterial?(): void
}): MenuItem[] {
  const items: MenuItem[] = []
  for (const section of modelMeshCommandSections(selection, options)) items.push(...section.items, { kind: 'separator' })
  for (const { mode, label, key } of meshModeShortcuts) items.push({
    kind: 'action', label, shortcut: key, onSelect: () => options.onMode(mode),
  })
  items.push({ kind: 'separator' })
  if (options.view) items.push(options.view)
  if (options.onEditMaterial) items.push({ kind: 'action', label: 'Edit material', onSelect: options.onEditMaterial })
  items.push({ kind: 'action', label: 'Exit Edit Mode', onSelect: options.onExit })
  return items
}
