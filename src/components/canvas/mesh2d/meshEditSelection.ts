import { meshFaceSourceHint } from '@/lib/editor/modifiers/meshSelectionScope'
import type { Layer } from '@/lib/types'
import type { Mesh2DSource } from '@/lib/types/mesh2d'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { MeshComponentSelection, type MeshComponentMode } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'

import type { MeshPathMode } from '@/lib/geometry/mesh2d/selection/MeshSelectionRoutes'
import { defaultMeshSoftSelection, type MeshSoftSelection } from '@/lib/geometry/mesh2d/selection/meshSoftSelection'

export const MESH_EDIT_LEVELS = [
  { mode: 'point', label: 'Vertex', key: '1' },
  { mode: 'edge', label: 'Edge', key: '2' },
  { mode: 'face', label: 'Face', key: '3' },
  { mode: 'border', label: 'Border', key: '4' },
  { mode: 'object', label: 'Object', key: '5' },
] as const

export interface MeshEditTools {
  readonly pathMode: MeshPathMode
  /** Logical edge parameter expressed as a percentage in the Edit dock. */
  readonly splitPercent: number
  readonly soft: MeshSoftSelection
  readonly targetWeld: boolean
  readonly addVertex: boolean
  readonly segments: number
  readonly pinch: number
  readonly slide: number
  readonly edgeSlide: number
  readonly weldTolerance: number
  readonly extrudeDistance: number
  readonly chamferDistance: number
}
export const defaultMeshEditTools: MeshEditTools = {
  pathMode: 'auto', splitPercent: 50, segments: 1, pinch: 0, slide: 0, edgeSlide: 10, addVertex: false, soft: defaultMeshSoftSelection, targetWeld: false,
  weldTolerance: 2, extrudeDistance: 8, chamferDistance: 8,
}

/** Transient panel/viewport selection report. Never persisted or put in Undo. */
export interface MeshSelectionSummary {
  readonly layerId: string
  readonly mode: MeshComponentMode
  readonly ids?: readonly string[]
  readonly edgeIds?: readonly string[]
  /** Queue the new internal edges for selection when the matching topology arrives. */
  readonly onConnected?: (hash: string, ids: readonly string[]) => void
  readonly targetWeldSource?: string
  readonly selectedVertexIsBoundary?: boolean
  readonly topologyHash?: string
  readonly modifierId?: string | null
  readonly selected: number
  readonly vertices: number
  readonly edges: number
  readonly faces: number
  readonly quads: number
}

/** Resolve a viewport component selection to unique source vertex IDs in mesh
 * order. Stale selections from a different layer or topology have no target. */
export function meshSelectionVertexIds(layer: Layer, selection: MeshSelectionSummary | null): readonly string[] {
  const geometry = layer.mesh2d?.geometry
  if (!geometry || !selection?.ids?.length || selection.layerId !== layer.id) return []
  if (selection.topologyHash && selection.topologyHash !== geometry.topology.topologyHash) return []
  const model = new MeshComponentSelection(geometry, Matrix2D.identity(), meshFaceSourceHint(layer))
  return model.vertices(selection.mode, selection.ids)
}

export { meshFaceSourceHint } from '@/lib/editor/modifiers/meshSelectionScope'
