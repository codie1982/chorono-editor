import type { ImportedUvChannel } from '../uv/importedUvChannels'
import type { UvProjectionFace } from '../uv/uvProjection'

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
  readonly projectionFaces?: readonly UvProjectionFace[]
  readonly triangleStride: number
  readonly triangles: Uint32Array
  readonly triangleCount: number
}
