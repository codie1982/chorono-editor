import type { Layer } from '@/lib/types'
import type { PhysicsClothAuthoring } from '@/lib/types/physics'

export const MAX_PHYSICS_CLOTHS = 32
export const MAX_CLOTH_VERTICES = 2048

/** Defaults for a lightweight planar sheet. Pins use the mesh's stable
 * vertex selection and are therefore stored on the Mesh2D layer. */
export function newPhysicsCloth(id: string, layerId: string): PhysicsClothAuthoring {
  const cloth: PhysicsClothAuthoring = {
    schemaVersion: 1, id, layerId, surfaceDensityKgPerSquareMeter: .25, stretchCompliance: .00025,
    shearCompliance: .001, bendCompliance: .01, dampingPerSecond: .8, iterations: 12, collisionRadiusPx: 1,
  }
  assertPhysicsCloth(cloth)
  return cloth
}

/** Validate portable values before preparing any solver buffers. */
export function assertPhysicsCloth(cloth: PhysicsClothAuthoring): void {
  if (!cloth || cloth.schemaVersion !== 1 || !validId(cloth.id) || !validId(cloth.layerId)
    || (cloth.pinTargetLayerId !== undefined && (!validId(cloth.pinTargetLayerId) || cloth.pinTargetLayerId === cloth.layerId))) {
    throw new Error('Invalid Cloth source or pin target.')
  }
  const ranges = [[cloth.surfaceDensityKgPerSquareMeter, .000001, 100_000],
    [cloth.stretchCompliance, 0, 100], [cloth.shearCompliance, 0, 100], [cloth.bendCompliance, 0, 100],
    [cloth.dampingPerSecond, 0, 100], [cloth.collisionRadiusPx, 0, 512]] as const
  if (!ranges.every(([value, min, max]) => Number.isFinite(value) && value >= min && value <= max)
    || !Number.isSafeInteger(cloth.iterations) || cloth.iterations < 1 || cloth.iterations > 32) {
    throw new RangeError('Cloth density, compliance, collision radius or iterations are outside the supported range.')
  }
}

/** Select plausible fixed-topology cloth candidates. Detailed topology and
 * live-driver diagnostics are deferred to the capture step. */
export function isPhysicsClothMesh(layer: Layer | undefined): boolean {
  const mesh = layer?.mesh2d
  return layer?.type === 'mesh2d' && !!mesh && mesh.geometry.topology.vertexIds.length <= MAX_CLOTH_VERTICES
    && !mesh.skin && !mesh.spatial && !mesh.spatialOperations?.length
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
}
