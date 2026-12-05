import type { Layer } from '@/lib/types'
import type { Mesh2DSource } from '@/lib/types/mesh2d'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { MeshComponentSelection, type MeshComponentMode } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'

export const MESH_EDIT_LEVELS = [
  { mode: 'point', label: 'Vertex', key: '1' },
  { mode: 'edge', label: 'Edge', key: '2' },
  { mode: 'face', label: 'Face', key: '3' },
  { mode: 'border', label: 'Border', key: '4' },
  { mode: 'object', label: 'Object', key: '5' },
] as const

/** Transient panel/viewport selection report. Never persisted or put in Undo. */
export interface MeshSelectionSummary {
  readonly layerId: string
  readonly mode: MeshComponentMode
  readonly ids?: readonly string[]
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

/** A legacy generator is a safe cell-layout hint only while current connectivity
 * still matches its retained source. Remeshing must use its explicit cell data.
 * Geometry is borrowed; no load-time migration or inferred triangle pairing. */
export function meshFaceSourceHint(layer: Layer): Mesh2DSource | undefined {
  const mesh = layer.mesh2d, source = layer.modifierStack?.source
  if (mesh?.source.kind === 'structuredGrid') return mesh.source
  if (mesh && source?.kind === 'mesh2d' && source.mesh.geometry.topology.topologyHash === mesh.geometry.topology.topologyHash)
    return source.mesh.source
  return undefined
}
