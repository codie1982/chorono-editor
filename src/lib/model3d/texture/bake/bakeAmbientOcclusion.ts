import { Ray, Vector3 } from 'three'
import { hasBakeOccluder, type buildBakeRayIndex } from './bakeSourceRayIndex'
import type { BakeTriangle } from './textureBakeSource'

const SAMPLE_COUNT = 32
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
const hemisphere = Array.from({ length: SAMPLE_COUNT }, (_, index) => {
  const area = (index + .5) / SAMPLE_COUNT, angle = GOLDEN_ANGLE * index
  return [Math.sqrt(area) * Math.cos(angle), Math.sqrt(area) * Math.sin(angle), Math.sqrt(1 - area)] as const
})

/** Reuse scratch space for one bake job. The cosine-weighted hemisphere
 * estimates unoccluded ambient irradiance from the fraction of clear rays.
 * Orient the hit triangle toward the cage so reflected meshes and back-side
 * low surfaces sample the intended side. Radius and ray bias use scene units.
 * Degenerate hit triangles return undefined and keep the neutral texel. */
export function createAmbientOcclusionSampler(index: ReturnType<typeof buildBakeRayIndex>, radius: number, charge: (work: number) => void) {
  const a = new Vector3(), b = new Vector3(), n = new Vector3()
  const tangent = new Vector3(), bitangent = new Vector3(), ray = new Ray()
  const bias = Math.max(1e-8, radius * 1e-5)
  return (surface: BakeTriangle, point: Vector3, outward: Vector3): number | undefined => {
    a.set(...surface.positions[1]).sub(b.set(...surface.positions[0]))
    n.set(...surface.positions[2]).sub(b).crossVectors(a, n)
    if (n.lengthSq() <= 1e-20) return undefined
    n.normalize()
    if (n.dot(outward) < 0) n.negate()
    tangent.set(Math.abs(n.z) > .9 ? 1 : 0, 0, Math.abs(n.z) > .9 ? 0 : 1).cross(n).normalize()
    bitangent.crossVectors(n, tangent)
    ray.origin.copy(point).addScaledVector(n, bias)
    let blocked = 0
    for (const [x, y, z] of hemisphere) {
      ray.direction.copy(tangent).multiplyScalar(x).addScaledVector(bitangent, y).addScaledVector(n, z)
      if (hasBakeOccluder(index, ray, radius, bias, charge)) blocked++
    }
    return Math.round(255 * (1 - blocked / SAMPLE_COUNT))
  }
}
