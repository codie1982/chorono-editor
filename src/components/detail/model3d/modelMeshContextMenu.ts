import type { MenuItem, MenuSubmenuItem } from '@/components/ui/ContextMenu'
import type { PolyEditSelection, PolySelectionMode } from '@/lib/model3d/modeling/poly/editSelection'
import { edgeSelectionActions, type EdgeSelectionAction } from '@/lib/model3d/modeling/poly/edgeSelection'
import { meshModeShortcuts } from '@/lib/model3d/modeling/poly/editModeShortcuts'

type MeshTool = 'extrude-face' | 'inset-face' | 'dissolve-edge' | 'target-weld'

const tools = {
  vertex: [{ tool: 'target-weld', label: 'Target Weld', count: 2, hint: 'Select two vertices. The last selected vertex is the target.' }],
  edge: [{ tool: 'dissolve-edge', label: 'Dissolve edge', count: 1, hint: 'Select one edge.' }],
  polygon: [
    { tool: 'extrude-face', label: 'Extrude face', count: 1, hint: 'Select one face.' },
    { tool: 'inset-face', label: 'Inset face', count: 1, hint: 'Select one face.' },
  ],
  border: [],
  element: [],
  object: [],
} as const satisfies Record<PolySelectionMode, readonly { tool: MeshTool; label: string; count: number; hint: string }[]>

const selectAllLabels = {
  vertex: 'Select all vertices', edge: 'Select all edges', polygon: 'Select all faces',
  border: 'Select all border edges', element: 'Select all elements',
}

/** Build the menu for the current component selection. Geometry actions start
 * the Inspector's existing previews; border and element actions select groups. */
export function buildModelMeshContextMenu(selection: PolyEditSelection, options: {
  hasComponents: boolean
  view?: MenuSubmenuItem
  onTool(tool: MeshTool): void
  onSelectAll(): void
  onEdgePattern(action: EdgeSelectionAction): void
  onClear(): void
  onMode(mode: PolySelectionMode): void
  onExit(): void
}): MenuItem[] {
  const items: MenuItem[] = tools[selection.mode].map(({ tool, label, count, hint }) => ({
    kind: 'action', label, disabled: selection.ids.length !== count,
    disabledReason: selection.ids.length !== count ? hint : undefined,
    onSelect: () => options.onTool(tool),
  }))
  if (selection.mode === 'edge') items.push(...edgeSelectionActions.map(({ id, label }) => ({
    kind: 'action' as const, label, disabled: !selection.ids.length,
    disabledReason: !selection.ids.length ? 'Select a starting edge.' : undefined,
    onSelect: () => options.onEdgePattern(id),
  })))
  if (selection.mode !== 'object') items.push(
    { kind: 'action', label: selectAllLabels[selection.mode], shortcut: '⌘A', disabled: !options.hasComponents, onSelect: options.onSelectAll },
    { kind: 'action', label: 'Clear component selection', disabled: !selection.ids.length, onSelect: options.onClear },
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
