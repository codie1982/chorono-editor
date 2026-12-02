import type { Mesh2DGeometry } from '../../types/mesh2d'
import type { Vec2 } from '../../geometry/CoordinateSystem'

/** Project a point and two local brush radius vectors through the same
 * evaluated triangle. Stable triangle order resolves shared edges; holes and
 * degenerate triangles have no hit. No bounds or nearest-face fallback. */
export function projectMeshSurface(geometry: Mesh2DGeometry, positions: ArrayLike<number>, point: Vec2, x: Vec2, y: Vec2) {
  const indices = geometry.topology.triangleIndices, uv = geometry.uvs
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 2, b = indices[i + 1] * 2, c = indices[i + 2] * 2
    const bx = positions[b] - positions[a], by = positions[b + 1] - positions[a + 1]
    const cx = positions[c] - positions[a], cy = positions[c + 1] - positions[a + 1]
    const det = bx * cy - by * cx
    if (!Number.isFinite(det) || Math.abs(det) < 1e-9) continue
    const weights = (p: Vec2) => [(p.x * cy - p.y * cx) / det, (bx * p.y - by * p.x) / det] as const
    const [wb, wc] = weights({ x: point.x - positions[a], y: point.y - positions[a + 1] })
    if (wb < -1e-7 || wc < -1e-7 || wb + wc > 1 + 1e-7) continue
    const map = (bWeight: number, cWeight: number) => ({
      x: (uv[b] - uv[a]) * bWeight + (uv[c] - uv[a]) * cWeight,
      y: (uv[b + 1] - uv[a + 1]) * bWeight + (uv[c + 1] - uv[a + 1]) * cWeight,
    })
    const center = map(wb, wc), u = map(...weights(x)), v = map(...weights(y))
    return { u: center.x + uv[a], v: center.y + uv[a + 1], ux: u.x, uy: u.y, vx: v.x, vy: v.y }
  }
  return null
}
