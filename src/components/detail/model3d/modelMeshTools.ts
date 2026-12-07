import type { PolyEditSelection, PolySelectionMode } from '@/lib/model3d/modeling/poly/editSelection'
import type { MeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import { edgeConnectTargets } from '@/lib/model3d/modeling/poly/edgeConnectTargets'

import { bridgeSelectionMatches, selectedBoundaryLoops, selectedOpenChain } from '@/lib/model3d/modeling/poly/boundaryEditTargets'
import { chamferSelectionMatches } from '@/lib/model3d/modeling/poly/chamferEdges'
import { detachedElementFaces } from '@/lib/model3d/modeling/object-tools/transferMeshElements'

export type MeshTool = 'extrude-face' | 'inset-face' | 'dissolve-edge' | 'connect-edges' | 'target-weld' | 'select-linked'
  | 'chamfer-edges' | 'fillet-edges' | 'extrude-boundary' | 'cap-border' | 'bevel-face' | 'bridge' | 'detach-element' | 'attach-object'

export interface MeshElementAvailability {
  readonly attachSources: readonly { id: string; name: string }[]
  readonly transferReason?: string
}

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
  selectionOnly?: boolean
}

/** Available geometry commands grouped by Edit Mesh component mode. */
export const modelMeshToolCatalog: Record<PolySelectionMode, readonly MeshToolDefinition[]> = {
  vertex: [{ tool: 'target-weld', label: 'Target Weld', count: 2, hint: 'Select two vertices. The last selected vertex is the target.' }],
  edge: [
    { tool: 'connect-edges', label: 'Connect edges', hint: 'Select opposite edges on planar quads or use Edge Ring.' },
    { tool: 'chamfer-edges', label: 'Chamfer edges', hint: 'Select one or more sharp edges with no shared vertices on a closed convex mesh.' },
    { tool: 'fillet-edges', label: 'Fillet edges', hint: 'Select sharp edges without shared vertices on a closed convex mesh.' },
    { tool: 'extrude-boundary', label: 'Extrude edges', hint: 'Select one edge or a continuous chain of open edges.' },
    { tool: 'bridge', label: 'Bridge edges', count: 2, hint: 'Select two open edges with no shared vertices.' },
    { tool: 'dissolve-edge', label: 'Dissolve edge', count: 1, hint: 'Select one interior edge between two coplanar faces.' },
  ],
  polygon: [
    { tool: 'extrude-face', label: 'Extrude face', count: 1, hint: 'Select one convex, planar face.' },
    { tool: 'inset-face', label: 'Inset face', count: 1, hint: 'Select one convex, planar face.' },
    { tool: 'bevel-face', label: 'Bevel face', count: 1, hint: 'Select one planar, convex face to offset and raise.' },
    { tool: 'bridge', label: 'Bridge faces', count: 2, hint: 'Select two separate faces with the same number of vertices.' },
    { tool: 'select-linked', label: 'Select Linked', selectionOnly: true, hint: 'Select one or more faces to expand to their connected elements.' },
  ],
  border: [
    { tool: 'cap-border', label: 'Cap border', hint: 'Select one complete planar boundary loop.' },
    { tool: 'extrude-boundary', label: 'Extrude border', hint: 'Select one complete boundary loop.' },
    { tool: 'bridge', label: 'Bridge borders', hint: 'Select two complete loops with the same number of vertices.' },
  ],
  element: [
    { tool: 'attach-object', label: 'Attach mesh', hint: 'Choose a second visible, unlocked static mesh in this scene.' },
    { tool: 'detach-element', label: 'Detach elements', hint: 'Select one or more elements and leave at least one on the source mesh.' },
  ],
  object: [],
}

export const meshSelectAllLabels = {
  vertex: 'Select all vertices', edge: 'Select all edges', polygon: 'Select all faces',
  border: 'Select all border edges', element: 'Select all elements',
}

/** Use the same selection prerequisites in the Inspector and context menu.
 * Geometry validators still check the selected topology when preview begins. */
export function meshToolsForSelection(selection: PolyEditSelection, mesh: MeshSnapshot, elements?: MeshElementAvailability) {
  const { mode, ids } = selection
  return modelMeshToolCatalog[mode].map(item => {
    const transferReason = item.tool === 'attach-object' || item.tool === 'detach-element' ? elements?.transferReason : undefined
    const countMatches = item.tool === 'attach-object' || (item.count === undefined ? ids.length > 0 : ids.length === item.count)
    return { ...item, hint: transferReason ?? item.hint, disabled: !!transferReason || !countMatches || !matchesTarget(item.tool, selection, mesh, elements) }
  })
}

/** Match topology prerequisites; metric, attribute and collision checks run on preview. */
function matchesTarget(tool: MeshTool, { mode, ids }: PolyEditSelection, mesh: MeshSnapshot, elements?: MeshElementAvailability) {
  switch (tool) {
    case 'connect-edges': return !!edgeConnectTargets(mesh, ids)
    case 'chamfer-edges':
    case 'fillet-edges': return chamferSelectionMatches(mesh, ids)
    case 'cap-border': return selectedBoundaryLoops(mesh, ids)?.length === 1
    case 'extrude-boundary': return mode === 'edge' ? !!selectedOpenChain(mesh, ids) : selectedBoundaryLoops(mesh, ids)?.length === 1
    case 'bridge': return (mode === 'edge' || mode === 'border' || mode === 'polygon') && bridgeSelectionMatches(mesh, mode, ids)
    case 'attach-object': return !!elements?.attachSources.length
    case 'detach-element': return !!detachedElementFaces(mesh, ids)
    default: return true
  }
}
