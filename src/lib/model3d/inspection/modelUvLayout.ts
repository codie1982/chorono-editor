import type { ImportedUvChannel } from '../uv/importedUvChannels'
import type { UvMeshFace } from '../uv/uvTopology'

/** Read-only imported UV chart. Each displayed triangle occupies six u/v
 * values. Triangle count describes the source, including undisplayed rows. */
export interface ModelUvLayout {
  readonly name: string
  readonly triangleCount: number
  readonly triangles: Float32Array
}


/** Detached editor copy for a single imported mesh. Triangles refer to the
 * source vertex index, whose UV-point handle is p followed by that index. */
export interface ModelUvEditableMesh {
  readonly channels: readonly ImportedUvChannel[]
  readonly projectionFaces?: readonly UvMeshFace[]
  readonly triangleStride: number
  readonly triangles: Uint32Array
  readonly triangleCount: number
}

/** A source face's corners in viewport CSS pixels, in original corner order. */
export interface ModelUvScreenFace {
  readonly id: string
  readonly corners: readonly { id: string; x: number; y: number }[]
}
