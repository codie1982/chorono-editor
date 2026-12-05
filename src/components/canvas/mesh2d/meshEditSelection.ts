import type { MeshComponentMode } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import type { MeshPathMode } from '@/lib/geometry/mesh2d/selection/MeshSelectionRoutes'
import { defaultMeshSoftSelection, type MeshSoftSelection } from '@/lib/geometry/mesh2d/selection/meshSoftSelection'

export const MESH_EDIT_LEVELS = [
  { mode: 'point', label: 'Vertex', key: '1' },
  { mode: 'edge', label: 'Edge', key: '2' },
  { mode: 'border', label: 'Border', key: '4' },
  { mode: 'face', label: 'Face', key: '3' },
  { mode: 'object', label: 'Object', key: '5' },
] as const

export interface MeshEditTools {
  readonly pathMode: MeshPathMode
  /** Logical edge parameter expressed as a percentage in the Edit dock. */
  readonly splitPercent: number
  readonly soft: MeshSoftSelection
  readonly targetWeld: boolean
  readonly weldTolerance: number
  readonly extrudeDistance: number
  readonly chamferDistance: number
}
export const defaultMeshEditTools: MeshEditTools = {
  pathMode: 'auto', splitPercent: 50, soft: defaultMeshSoftSelection, targetWeld: false,
  weldTolerance: 2, extrudeDistance: 8, chamferDistance: 8,
}

/** Transient panel/viewport selection report. Never persisted or put in Undo. */
export interface MeshSelectionSummary {
  readonly layerId: string
  readonly mode: MeshComponentMode
  readonly ids?: readonly string[]
  readonly edgeIds?: readonly string[]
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
