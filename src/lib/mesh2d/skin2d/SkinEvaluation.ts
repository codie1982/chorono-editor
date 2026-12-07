import type { Mesh2DGeometry } from '../../types/mesh2d'
import { Matrix2D } from '../../geometry/Matrix2D'
import type { MeshSkin2D } from './types'

/** Pure LBS in mesh-local pixels, with clockwise affine bone palette entries.
 * Palette maps rest mesh coordinates to current mesh coordinates, including
 * inverse binds. Pinned and unweighted vertices stay at rest. Connectivity, UV and inputs
 * are borrowed unchanged. Throws for missing palette entries; validation and
 * stale-source diagnosis belong to the frame adapter. */
export function evaluateSkinPositions(geometry: Mesh2DGeometry, skin: MeshSkin2D, palette: ReadonlyMap<string, Matrix2D>,
  pins?: ReadonlySet<string>): number[] {
  const weights = new Map(skin.vertices.map(vertex => [vertex.vertexId, vertex]))
  return geometry.positions.map((value, offset) => {
    const id = geometry.topology.vertexIds[Math.floor(offset / 2)]
    if (pins?.has(id)) return value
    const vertex = weights.get(id)
    if (!vertex?.influences.length || !skin.envelope || !vertex.envelope) return value
    const point = { x: geometry.positions[offset - offset % 2], y: geometry.positions[offset - offset % 2 + 1] }
    let sum = 0
    for (const influence of vertex.influences) {
      const matrix = palette.get(influence.boneId)
      if (!matrix) throw new Error('Missing skin bone palette entry.')
      const transformed = matrix.applyToPoint(point)
      sum += influence.weight * (offset % 2 ? transformed.y : transformed.x)
    }
    return value + skin.envelope * vertex.envelope * (sum - value)
  })
}
