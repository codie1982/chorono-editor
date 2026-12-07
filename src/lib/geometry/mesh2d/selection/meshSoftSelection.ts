import type { Mesh2DGeometry } from '../../../types/mesh2d'
import { meshSoftWeightsForCoordinates, type MeshSoftSelection } from '@/lib/geometry/selection/softSelection'

export { meshSoftInfluence, type MeshSoftSelection } from '@/lib/geometry/selection/softSelection'

export const defaultMeshSoftSelection: MeshSoftSelection = {
  enabled: false, falloff: 40, pinch: 0, bubble: 0,
}

/** Adapt existing 2D mesh-local pixel coordinates to the shared falloff. */
export function meshSoftWeights(geometry: Mesh2DGeometry, selectedIds: readonly string[],
  settings: MeshSoftSelection): ReadonlyMap<string, number> | undefined {
  return meshSoftWeightsForCoordinates(geometry.topology.vertexIds, selectedIds, settings, 2,
    (index, axis) => geometry.positions[index * 2 + axis])
}
