import type { Matrix2D } from '../../geometry/Matrix2D'
import type { Mesh2DGeometry } from '../../types/mesh2d'

/** Rasterize atlas texel centers through the evaluated receiver triangles.
 * UVs outside the unit atlas are clipped and degenerate triangles contribute
 * nothing. World positions and target opacity use composition pixels. Shared
 * edges and overlapping contributions combine by maximum opacity. */
export function rasterizeDynamicContact(
  size: number,
  coverage: Uint8Array,
  geometry: Mesh2DGeometry,
  positions: ArrayLike<number>,
  world: Matrix2D,
  sample: (x: number, y: number) => number,
  spend: (work: number) => void,
): void {
  const { uvs, topology: { triangleIndices } } = geometry
  for (let i = 0; i < triangleIndices.length; i += 3) {
    const a = triangleIndices[i] * 2, b = triangleIndices[i + 1] * 2, c = triangleIndices[i + 2] * 2
    const ax = uvs[a] * size, ay = uvs[a + 1] * size
    const bx = uvs[b] * size, by = uvs[b + 1] * size
    const cx = uvs[c] * size, cy = uvs[c + 1] * size
    const det = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (Math.abs(det) < 1e-9) continue
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - .5))
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - .5))
    const x1 = Math.min(size - 1, Math.floor(Math.max(ax, bx, cx) - .5))
    const y1 = Math.min(size - 1, Math.floor(Math.max(ay, by, cy) - .5))
    if (x1 < x0 || y1 < y0) continue
    spend((x1 - x0 + 1) * (y1 - y0 + 1))
    const p = world.applyToPoint({ x: positions[a], y: positions[a + 1] })
    const q = world.applyToVector({ x: positions[b] - positions[a], y: positions[b + 1] - positions[a + 1] })
    const r = world.applyToVector({ x: positions[c] - positions[a], y: positions[c + 1] - positions[a + 1] })
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + .5 - ax, dy = y + .5 - ay
      const u = (dx * (cy - ay) - dy * (cx - ax)) / det
      const v = ((bx - ax) * dy - (by - ay) * dx) / det
      if (u < -1e-7 || v < -1e-7 || u + v > 1 + 1e-7) continue
      const index = y * size + x
      if (coverage[index] < 255) coverage[index] = Math.max(coverage[index], sample(p.x + u * q.x + v * r.x, p.y + u * q.y + v * r.y))
    }
  }
}

/** Capture changed atlas bytes as ordered start, length, opacity runs.
 * Mutates the previous checkpoint only and preserves already baked contact. */
export function encodeDynamicContactFrame(previous: Uint8Array, next: Uint8Array): number[] {
  const runs: number[] = []
  for (let i = 0; i < next.length;) {
    const alpha = next[i]
    if (alpha <= previous[i]) { i++; continue }
    const first = i++
    while (i < next.length && next[i] === alpha && alpha > previous[i]) i++
    previous.fill(alpha, first, i)
    runs.push(first, i - first, alpha)
  }
  return runs
}
