import type { PolyEditSelection, PolySelectionMode } from '@/lib/model3d/modeling/poly/editSelection'

export type MeshTool = 'extrude-face' | 'inset-face' | 'dissolve-edge' | 'target-weld' | 'select-linked'
export type MeshSelectionCommand = 'invert' | 'edges-by-vertex' | 'faces-by-vertex' | 'faces-by-angle'

/** Describe view-local selection commands once for the Inspector and menus.
 * Invert can act on an empty selection. Directional queries require a seed. */
export function meshSelectionActions(mode: PolySelectionMode, hasSelection: boolean, hasComponents: boolean) {
  if (mode === 'object') return []
  const actions: { id: MeshSelectionCommand; label: string; disabled: boolean }[] = [
    { id: 'invert', label: 'Invert Selection', disabled: !hasComponents },
  ]
  if (mode === 'vertex') actions.push(
    { id: 'edges-by-vertex', label: 'Select Edges by Vertex', disabled: !hasSelection },
    { id: 'faces-by-vertex', label: 'Select Faces by Vertex', disabled: !hasSelection },
  )
  if (mode === 'polygon') actions.push({ id: 'faces-by-angle', label: 'Select Faces by Angle', disabled: !hasSelection })
  return actions
}

interface MeshToolDefinition {
  tool: MeshTool
  label: string
  count?: number
  hint: string
}

const tools: Record<PolySelectionMode, readonly MeshToolDefinition[]> = {
  vertex: [{ tool: 'target-weld', label: 'Target Weld', count: 2, hint: 'Select two vertices. The last selected vertex is the target.' }],
  edge: [{ tool: 'dissolve-edge', label: 'Dissolve edge', count: 1, hint: 'Select one edge to dissolve.' }],
  polygon: [
    { tool: 'extrude-face', label: 'Extrude face', count: 1, hint: 'Select one convex, planar face.' },
    { tool: 'inset-face', label: 'Inset face', count: 1, hint: 'Select one convex, planar face.' },
    { tool: 'select-linked', label: 'Select Linked', hint: 'Select one or more faces to expand to their connected elements.' },
  ],
  border: [],
  element: [],
  object: [],
}

export const meshSelectAllLabels = {
  vertex: 'Select all vertices', edge: 'Select all edges', polygon: 'Select all faces',
  border: 'Select all border edges', element: 'Select all elements',
}

/** Use the same selection prerequisites in the Inspector and context menu.
 * Geometry validators still check the selected topology when preview begins. */
export function meshToolsForSelection(selection: PolyEditSelection) {
  return tools[selection.mode].map(item => ({
    ...item, disabled: item.count === undefined ? !selection.ids.length : selection.ids.length !== item.count,
  }))
}
