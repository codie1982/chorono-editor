import type { Mesh2DGeometry } from '@/lib/types/mesh2d'
import { Mesh2DTopologyValidator } from './Mesh2DTopologyValidator'

/** A material point in the validated triangle with the same ordered vertex IDs. */
export interface MeshSurfaceCoordinate {
  readonly topologyHash: string
  readonly indices: readonly [number, number, number]
  readonly vertexIds: readonly [string, string, string]
  readonly r: number
  readonly v: number
}

/** Evaluate the existing barycentric coefficients against current local px.
 * Mesh topology changes are explicit and never bind to a different triangle. */
export function resolveMeshSurfaceCoordinate(mesh: Mesh2DGeometry, coordinate: MeshSurfaceCoordinate) {
  const { indices: [a, b, c], vertexIds, r, v } = coordinate
  if (mesh.topology.topologyHash !== coordinate.topologyHash ||
    mesh.topology.vertexIds[a] !== vertexIds[0] || mesh.topology.vertexIds[b] !== vertexIds[1] ||
    mesh.topology.vertexIds[c] !== vertexIds[2]) throw new Error('Particle emission surface topology changed')
  const p = mesh.positions
  return { x: p[a * 2] * (1 - r) + p[b * 2] * r * (1 - v) + p[c * 2] * r * v,
    y: p[a * 2 + 1] * (1 - r) + p[b * 2 + 1] * r * (1 - v) + p[c * 2 + 1] * r * v }
}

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
    return resolveMeshSurfaceCoordinate(this.geometry, this.coordinate(u, v))
  }

  /** Capture the sampled triangle and local barycentric coordinates once. */
  coordinate(u: number, v: number): MeshSurfaceCoordinate {
    if (![u, v].every(n => Number.isFinite(n) && n >= 0 && n < 1)) throw new RangeError('Surface samples must lie in [0,1)')
    const target = u * this.total, index = this.cumulative.findIndex(area => area > target)
    const previous = index ? this.cumulative[index - 1] : 0, r = Math.sqrt((target - previous) / (this.cumulative[index] - previous))
    const { triangleIndices: t, vertexIds, topologyHash } = this.geometry.topology
    const a = t[index * 3], b = t[index * 3 + 1], c = t[index * 3 + 2]
    return { topologyHash, indices: [a, b, c], vertexIds: [vertexIds[a], vertexIds[b], vertexIds[c]], r, v }
  }
}
