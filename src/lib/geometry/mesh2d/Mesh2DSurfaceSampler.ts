import type { Mesh2DGeometry } from '@/lib/types/mesh2d'
import { Mesh2DTopologyValidator } from './Mesh2DTopologyValidator'

/**
 * Area-weighted uniform sampling of actual validated Mesh2D triangles. Owns
 * only a cumulative area table and borrows immutable local positions/topology.
 * u chooses triangle area and its residual selects the first barycentric
 * coordinate; sqrt corrects the radial Jacobian, v supplies the other coordinate.
 * Holes remain empty because no triangle covers them. No AABB/hull fallback.
 */
export class Mesh2DSurfaceSampler {
  private readonly cumulative: number[] = []
  private readonly total: number
  constructor(private readonly geometry: Mesh2DGeometry) {
    if (!new Mesh2DTopologyValidator().validate(geometry).valid) throw new Error('Particle surface requires valid Mesh2D topology')
    let area = 0
    const p = geometry.positions, triangles = geometry.topology.triangleIndices
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i] * 2, b = triangles[i + 1] * 2, c = triangles[i + 2] * 2
      area += Math.abs((p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a])) / 2
      this.cumulative.push(area)
    }
    if (!Number.isFinite(area) || area <= 0) throw new Error('Particle surface has no finite area')
    this.total = area
  }

  /** Inputs are independent uniform values in [0,1); output is an owned local-pixel point. */
  sample(u: number, v: number): { x: number; y: number } {
    if (![u, v].every(n => Number.isFinite(n) && n >= 0 && n < 1)) throw new RangeError('Surface samples must lie in [0,1)')
    const target = u * this.total, index = this.cumulative.findIndex(area => area > target)
    const previous = index ? this.cumulative[index - 1] : 0, r = Math.sqrt((target - previous) / (this.cumulative[index] - previous))
    const p = this.geometry.positions, t = this.geometry.topology.triangleIndices
    const a = t[index * 3] * 2, b = t[index * 3 + 1] * 2, c = t[index * 3 + 2] * 2
    return { x: p[a] * (1 - r) + p[b] * r * (1 - v) + p[c] * r * v,
      y: p[a + 1] * (1 - r) + p[b + 1] * r * (1 - v) + p[c + 1] * r * v }
  }
}
