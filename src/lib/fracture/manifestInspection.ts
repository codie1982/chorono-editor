import { fractureFragmentColor } from './AppliedFractureOverlay'
import type { FractureRegionGeneration } from '../types/fracture'
import type { ChronoScene } from '../types'

/** Borrow a portable generation and return a detached page in source-local
 * pixels. Geometry details have a per-page point budget; exact full topology
 * remains available in the portable scene. No palettes are written to paint. */
export function summarizeFractureManifest(generation: FractureRegionGeneration, { offset = 0, limit = 16, details = false } = {}) {
  const fragments = generation.fragments.slice(offset, offset + limit)
  const ids = new Set(fragments.map(fragment => fragment.id))
  let budget = 1024
  const topology = fragments.map((fragment, index) => {
    const { id, seedId, cellIndex, componentIndex, areaPx2, centroidPx, boundsPx, geometry, colliderParts, boundaryRings } = fragment
    const points = boundaryRings.reduce((sum, ring) => sum + ring.points.length, 0)
    const include = details && points <= budget
    if (include) budget -= points
    return { id, seedId, cellIndex, componentIndex, areaPx2, centroidPx, boundsPx,
      color: fractureFragmentColor(generation.generationId, id, undefined, offset + index),
      topologyHash: geometry.topology.topologyHash, vertexCount: geometry.topology.vertexIds.length,
      triangleCount: geometry.topology.triangleIndices.length / 3, colliderCount: colliderParts.length,
      ...(details ? { ringPointCount: points, ringsTruncated: !include,
        ...(include ? { boundaryRings } : {}) } : {}),
    }
  })
  return { schemaVersion: generation.schemaVersion, generationId: generation.generationId,
    groupLayerId: generation.generationId + '-group', sourceLayerId: generation.source.ownerId,
    topologyHash: generation.topologyHash, algorithm: generation.algorithm, generationIndex: generation.generationIndex,
    sourceAreaPx2: generation.source.areaPx2, requestedFragmentCount: generation.requestedFragmentCount,
    realizedFragmentCount: generation.fragments.length,
    totalAreaPx2: generation.fragments.reduce((total, fragment) => total + fragment.areaPx2, 0),
    geometryAuthoring: generation.geometryAuthoring, page: { offset, limit,
      nextOffset: offset + limit < generation.fragments.length ? offset + limit : null },
    fragments: topology, adjacency: generation.adjacency.filter(link => ids.has(link.fragmentAId) || ids.has(link.fragmentBId)).slice(0, 256),
  }
}

/** Read only a geometry generation published through the independent Apply
 * flow. Historical combined-bake generations retain their existing inspector. */
export function inspectFractureManifest(scene: ChronoScene, input: { generationId: string; offset?: number; limit?: number }) {
  const { generationId, offset = 0, limit = 16 } = input
  if (typeof generationId !== 'string' || !Number.isSafeInteger(offset) || offset < 0 || offset > 255
    || !Number.isSafeInteger(limit) || limit < 1 || limit > 24) throw new Error('Choose a valid fracture manifest page.')
  const generation = scene.physics?.fractureGenerations?.find(item => item.generationId === generationId)
  if (generation?.schemaVersion !== 2 || !generation.geometryAuthoring) throw new Error('Choose an applied fracture generation.')
  return summarizeFractureManifest(generation, { offset, limit, details: true })
}
