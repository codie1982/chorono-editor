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
  readonly channels: readonly import('../uv/modelUvChannels').ModelUvChannel[]
  readonly triangles: Uint32Array
  readonly triangleCount: number
}
