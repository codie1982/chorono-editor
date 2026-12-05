import { containsMesh2DPoint } from '@/lib/geometry/mesh2d'
import type { FracturePoint2D, FractureRegionFragmentGeometry, FractureRegionGeneration, FractureSeedPoint } from '@/lib/types/fracture'
import { FractureFragmentAdjacencyBuilder } from './FractureFragmentAdjacencyBuilder'
import { hashFractureRegionGeneration } from './FractureManifestHash'
import type { FractureClippedRegionComponent } from './FractureRegionClipper'
import { snapshotFractureRegionSource, type FractureSourceRegion } from './FractureSourceRegionCompiler'

export interface FractureRegionCell {
  readonly components: readonly FractureClippedRegionComponent[]
  /** Actual site, if the pattern used a sample to define this cell. */
  readonly site?: FracturePoint2D
}

interface RegionPartitionInput {
  readonly generationId: string
  readonly sourceOwnerId: string
  readonly sourceRegion: FractureSourceRegion
  readonly seed: number
  readonly geometryAuthoring: NonNullable<FractureRegionGeneration['geometryAuthoring']>
  readonly algorithm: FractureRegionGeneration['algorithm']
  readonly cells: readonly FractureRegionCell[]
}

/**
 * Record an already-computed source-local partition in the portable format.
 * Each occupied cell owns one site; disconnected components share its cell ID.
 * A deterministic interior triangle centroid represents cells without a
 * numerical site. A supplied site must belong to exactly one component.
 * Geometry, UVs, appearance address space and collider pieces stay detached
 * from render and worker state. The seed slots never rerun geometry here.
 */
export function buildFractureRegionPartitionManifest(input: RegionPartitionInput): FractureRegionGeneration {
  const { generationId, sourceOwnerId, sourceRegion, seed, geometryAuthoring, algorithm, cells } = input
  const seeds: FractureSeedPoint[] = []
  const fragments: FractureRegionFragmentGeometry[] = []
  cells.forEach(({ components, site }, cellIndex) => {
    if (!components.length) throw new Error('Fracture partition contains an empty cell.')
    const representative = site ?? firstTriangleCentroid(components[0])
    const seedId = `${generationId}-seed-${cellIndex}`
    seeds.push(Object.freeze({ id: seedId, ...representative }))
    let owners = 0
    components.forEach((component, componentIndex) => {
      const containsSeed = containsMesh2DPoint(component.geometry, representative.x, representative.y, 1e-7)
      if (containsSeed) owners++
      fragments.push(Object.freeze({
        ...component, geometry: inheritedTextureAddressing(component, sourceRegion),
        id: `${generationId}-fragment-${fragments.length}`, seedId, cellIndex, componentIndex, containsSeed,
      }))
    })
    if (owners !== 1) throw new Error('Fracture cell site cannot be assigned to one material component.')
  })
  const manifest: Omit<FractureRegionGeneration, 'topologyHash'> = {
    schemaVersion: 2, generationId, generationIndex: 0, parentId: sourceOwnerId, rootSeed: seed, generationAttempt: 0,
    geometryAuthoring, requestedFragmentCount: cells.length, source: snapshotFractureRegionSource(sourceOwnerId, sourceRegion),
    algorithm: Object.freeze({ ...algorithm }), seeds: Object.freeze(seeds), fragments: Object.freeze(fragments),
    adjacency: new FractureFragmentAdjacencyBuilder().build(fragments),
  }
  return Object.freeze({ ...manifest, topologyHash: hashFractureRegionGeneration(manifest) })
}

/** Use the first triangle eligible for the common portable owner tolerance.
 * A triangle's centroid is interior even when a component's centroid is in a hole. */
function firstTriangleCentroid(component: FractureClippedRegionComponent): FracturePoint2D {
  const { positions, topology } = component.geometry
  for (let i = 0; i < topology.triangleIndices.length; i += 3) {
    const a = 2 * topology.triangleIndices[i], b = 2 * topology.triangleIndices[i + 1], c = 2 * topology.triangleIndices[i + 2]
    const ax = positions[a], ay = positions[a + 1], bx = positions[b], by = positions[b + 1], cx = positions[c], cy = positions[c + 1]
    if (Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) > 1e-7) {
      return { x: (ax + bx + cx) / 3, y: (ay + by + cy) / 3 }
    }
  }
  throw new Error('Fracture partition produced a component below the portable site resolution.')
}

/** Keep original Mesh2D image wrap and UV bounds for every independent piece. */
function inheritedTextureAddressing(component: FractureClippedRegionComponent, source: FractureSourceRegion) {
  const { textureWrap, textureReferenceBounds } = source.geometry
  if (!textureWrap && !textureReferenceBounds) return component.geometry
  return Object.freeze({
    ...component.geometry,
    ...(textureWrap ? { textureWrap } : {}),
    ...(textureReferenceBounds ? { textureReferenceBounds: Object.freeze({ ...textureReferenceBounds }) } : {}),
  })
}
