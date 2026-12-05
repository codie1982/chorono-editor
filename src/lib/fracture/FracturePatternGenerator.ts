import type { FracturePattern, FracturePoint2D, FractureRegionGeneration } from '@/lib/types/fracture'
import { DEFAULT_FRACTURE_GENERATION_BUDGETS } from './FractureGenerationHierarchyCompiler'
import { fracturePatternCells } from './FracturePatternCells'
import { normalizeFracturePattern } from './FracturePatternSettings'
import { FractureRegionClipper } from './FractureRegionClipper'
import { buildFractureRegionPartitionManifest, type FractureRegionCell } from './FractureRegionPartitionManifest'
import type { FractureSourceRegion } from './FractureSourceRegionCompiler'

interface PatternInput {
  readonly generationId: string
  readonly sourceOwnerId: string
  readonly sourceRegion: FractureSourceRegion
  readonly pattern: FracturePattern
  readonly seed: number
  readonly geometryAuthoring: NonNullable<FractureRegionGeneration['geometryAuthoring']>
  readonly centerLocal?: FracturePoint2D
}

/**
 * Clip Grid, Brick, Angled, Wood or Glass cells against one immutable
 * source-local triangle region. Empty cells consume no portable identity.
 * Source holes and concavities follow the shared clipped triangle domain,
 * disconnected components retain the same cell identity and UVs stay in
 * their original address space. Admission and area checks happen before
 * publishing a standard portable region manifest. No job or solver is owned.
 */
export function generateFracturePattern(input: PatternInput): FractureRegionGeneration {
  const { sourceRegion, seed, generationId, centerLocal } = input
  const pattern = normalizeFracturePattern(input.pattern)
  const budgets = DEFAULT_FRACTURE_GENERATION_BUDGETS
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('Fracture seed must be an unsigned 32-bit integer.')
  if (sourceRegion.geometry.topology.triangleIndices.length / 3 > budgets.maxTriangles) {
    throw new RangeError('Fracture pattern source exceeds the shared triangle budget.')
  }
  const clipper = new FractureRegionClipper()
  const occupied: FractureRegionCell[] = []
  let fragments = 0, triangles = 0, area = 0
  const cells = fracturePatternCells(sourceRegion, pattern, seed, centerLocal)
  for (let ordinal = 0; ordinal < cells.length; ordinal++) {
    const { shell, site } = cells[ordinal]
    const components = clipper.clip(sourceRegion.geometry, shell, `${generationId}-cell-${ordinal}`)
    if (!components.length) continue
    for (const component of components) {
      fragments++
      triangles += component.geometry.topology.triangleIndices.length / 3
      area += component.areaPx2
    }
    if (fragments > budgets.maxFragments || triangles > budgets.maxTriangles) {
      throw new RangeError('Fracture pattern exceeds the shared fragment or triangle budget.')
    }
    occupied.push({ components, site })
  }
  if (Math.abs(area - sourceRegion.areaPx2) > Math.max(1e-5, sourceRegion.areaPx2 * 1e-7)) {
    throw new Error('Fracture pattern does not preserve the filled source area.')
  }
  if (occupied.length < 2) throw new Error('The pattern does not separate this source into multiple occupied cells.')
  return buildFractureRegionPartitionManifest({
    ...input, geometryAuthoring: Object.freeze({ ...input.geometryAuthoring, pattern }),
    algorithm: { id: 'pattern-region', version: '1', compilerVersion: 1 }, cells: occupied,
  })
}
