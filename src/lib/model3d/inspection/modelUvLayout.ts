/** Read-only imported UV chart. Each displayed triangle occupies six u/v
 * values. Triangle count describes the source, including undisplayed rows. */
export interface ModelUvLayout {
  readonly name: string
  readonly triangleCount: number
  readonly triangles: Float32Array
}
