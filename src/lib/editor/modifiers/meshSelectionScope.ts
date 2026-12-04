import { Matrix2D } from '../../geometry/Matrix2D'
import { MeshComponentSelection, type MeshComponentMode } from '../../geometry/mesh2d/selection/MeshComponentSelection'
import type { Layer } from '../../types'
import type { Mesh2DGeometry, Mesh2DSource } from '../../types/mesh2d'

export interface MeshModifierSelection {
  readonly kind: 'meshComponents'
  readonly mode: Exclude<MeshComponentMode, 'object'>
  readonly ids: readonly string[]
  readonly topologyHash: string
}

/** A legacy generator is a safe cell-layout hint only while the connectivity
 * matches its retained source. Remeshing always uses explicit cell data. */
export function meshFaceSourceHint(layer: Layer): Mesh2DSource | undefined {
  const mesh = layer.mesh2d, source = layer.modifierStack?.source
  if (mesh?.source.kind === 'structuredGrid') return mesh.source
  if (mesh && source?.kind === 'mesh2d' && source.mesh.geometry.topology.topologyHash === mesh.geometry.topology.topologyHash)
    return source.mesh.source
  return undefined
}

/** Capture an exact component selection on the stage input. A stale selection
 * fails before admission; the persisted stable IDs identify the vertices that
 * can move, including shared corners. No transient selection IDs persist. */
export function captureMeshModifierSelection(geometry: Mesh2DGeometry, layer: Layer, selection: MeshModifierSelection) {
  if (geometry.topology.topologyHash !== selection.topologyHash)
    throw new Error('Mesh topology changed. Select the components again.')
  if (!selection.ids.length) throw new Error('Select mesh components first.')
  const model = new MeshComponentSelection(geometry, Matrix2D.identity(), meshFaceSourceHint(layer))
  const current = new Set(model.allIds(selection.mode))
  if (selection.ids.some(id => !current.has(id))) throw new Error('A selected mesh component no longer exists.')
  return { topologyHash: selection.topologyHash, vertexIds: model.vertices(selection.mode, selection.ids) }
}
