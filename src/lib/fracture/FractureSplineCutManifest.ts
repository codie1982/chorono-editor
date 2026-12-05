import type { FractureRegionGeneration } from '@/lib/types/fracture'
import type { FractureClippedRegionComponent } from './FractureRegionClipper'
import { buildFractureRegionPartitionManifest } from './FractureRegionPartitionManifest'
import type { FractureSourceRegion } from './FractureSourceRegionCompiler'
import { FRACTURE_MAX_SITE_COUNT } from './FractureVariableDistribution'

/** Record a real Spline partition in the standard portable region format.
 * Each connected piece has one deterministic triangle-interior representative
 * in the seed slot so common ownership validation also covers concave pieces.
 * Positions, UVs, colliders and rings come directly from the partition result.
 * The representative points do not drive a second geometry generation. */
export function buildFractureSplineCutManifest(input: {
  readonly generationId: string
  readonly sourceOwnerId: string
  readonly sourceRegion: FractureSourceRegion
  readonly seed: number
  readonly geometryAuthoring: NonNullable<FractureRegionGeneration['geometryAuthoring']>
  readonly components: readonly FractureClippedRegionComponent[]
}): FractureRegionGeneration {
  const { components } = input
  if (components.length < 2 || components.length > FRACTURE_MAX_SITE_COUNT) {
    throw new Error('The Spline cut must produce between 2 and 100 connected pieces.')
  }
  return buildFractureRegionPartitionManifest({
    ...input,
    algorithm: { id: 'spline-cut-region', version: '1', compilerVersion: 1 },
    cells: components.map(component => ({ components: [component] })),
  })
}
