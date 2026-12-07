import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import type {
  AnyFractureGeneration,
  FractureGenerationBudgetLimits,
  FractureGenerationBudgetUsage,
  FractureGenerationHierarchy,
  FractureGenerationLineageEntry,
} from '@/lib/types/fracture'
import { FractureManifestValidator } from './FractureManifestValidator'
import { FractureRegionManifestValidator } from './FractureRegionManifestValidator'

export const DEFAULT_FRACTURE_GENERATION_BUDGETS: FractureGenerationBudgetLimits = Object.freeze({
  maxDepth: 3,
  maxGenerations: 16,
  maxFragments: 256,
  maxTriangles: 4096,
  maxPortableBytes: 8 * 1024 * 1024,
})

/**
 * Validates an ordered root/child topology forest and admits it against limits.
 *
 * The first manifest is the only generation-zero root. Each child names a
 * fragment owned by an earlier generation, and its depth is its parent's
 * depth plus one. Static regional children also declare their exact generation
 * identity and can only divide a source fragment once. Legacy convex graphs
 * retain their original contract. Usage comes from realized geometry and UTF-8
 * portable JSON. Instances retain no scene or solver data.
 */
export class FractureGenerationHierarchyCompiler {
  private readonly convexValidator = new FractureManifestValidator()
  private readonly regionValidator = new FractureRegionManifestValidator()

  /** Compile an immutable lineage manifest or fail before solver allocation. */
  compile(
    generations: readonly AnyFractureGeneration[],
    limits: Partial<FractureGenerationBudgetLimits> = {},
  ): FractureGenerationHierarchy {
    generations.forEach(generation => {
      if (generation.schemaVersion === 1) this.convexValidator.validate(generation)
      else this.regionValidator.validate(generation)
    })
    return this.compileValidated(generations, limits)
  }

  /** Validate parent ownership, ordering and budgets for individually verified
   * manifests. The portable reader already checked geometry and hashes. */
  compileValidated(
    generations: readonly AnyFractureGeneration[],
    limits: Partial<FractureGenerationBudgetLimits> = {},
  ): FractureGenerationHierarchy {
    if (!generations.length) throw new Error('Fracture hierarchy requires one root generation')
    const resolvedLimits = resolveLimits(limits)
    const generationIds = new Set<string>()
    const dividedStaticParents = new Set<string>()
    const fragmentOwner = new Map<string, AnyFractureGeneration>()
    const entries: FractureGenerationLineageEntry[] = []

    generations.forEach((generation, index) => {
      if (generationIds.has(generation.generationId)) {
        throw new Error(`Duplicate fracture generation id: ${generation.generationId}`)
      }
      generationIds.add(generation.generationId)
      if (index === 0) {
        if (generation.generationIndex !== 0) throw new Error('Fracture hierarchy root must be generation zero')
        entries.push(Object.freeze({ generationId: generation.generationId, generationIndex: 0 }))
      } else {
        const parent = fragmentOwner.get(generation.parentId)
        if (!parent || generation.generationIndex < 1 || generation.source.ownerId !== generation.parentId
          || generation.generationIndex !== parent.generationIndex + 1) {
          throw new Error(`Fracture child lineage is invalid: ${generation.generationId}`)
        }
        if (generation.schemaVersion === 2) {
          const lineage = generation.geometryAuthoring?.lineage
          if (parent.schemaVersion !== 2 || !parent.geometryAuthoring || !lineage || lineage.parentGenerationId !== parent.generationId
            || lineage.parentFragmentId !== generation.parentId || dividedStaticParents.has(generation.parentId)) {
            throw new Error(`Authored fracture child lineage is invalid or already divided: ${generation.generationId}`)
          }
          dividedStaticParents.add(generation.parentId)
        }
        entries.push(Object.freeze({
          generationId: generation.generationId,
          generationIndex: generation.generationIndex,
          parentGenerationId: parent.generationId,
          parentFragmentId: generation.parentId,
        }))
      }
      generation.fragments.forEach(fragment => {
        if (fragmentOwner.has(fragment.id)) throw new Error(`Duplicate fracture fragment id: ${fragment.id}`)
        fragmentOwner.set(fragment.id, generation)
      })
    })

    const usage = Object.freeze(measureFractureGenerationUsage(generations))
    assertFractureGenerationUsage(usage, resolvedLimits)
    const withoutHash = {
      schemaVersion: 1 as const,
      rootGenerationId: generations[0].generationId,
      entries: Object.freeze(entries),
      limits: resolvedLimits,
      usage,
    }
    return Object.freeze({
      ...withoutHash,
      hierarchyHash: hashCanonicalRecords('fracture-generation-hierarchy-v1', [canonicalJson(withoutHash)]),
    })
  }
}

function resolveLimits(value: Partial<FractureGenerationBudgetLimits>): FractureGenerationBudgetLimits {
  const limits = Object.freeze({ ...DEFAULT_FRACTURE_GENERATION_BUDGETS, ...value })
  const fields: Array<keyof FractureGenerationBudgetLimits> = [
    'maxDepth', 'maxGenerations', 'maxFragments', 'maxTriangles', 'maxPortableBytes',
  ]
  if (fields.some(field => !Number.isSafeInteger(limits[field]) || limits[field] < 1)) {
    throw new RangeError('Fracture hierarchy budgets must be positive safe integers')
  }
  if (limits.maxDepth > 8 || limits.maxGenerations > 32 || limits.maxFragments > 4096
    || limits.maxTriangles > 65_536 || limits.maxPortableBytes > 64 * 1024 * 1024) {
    throw new RangeError('Fracture hierarchy budget exceeds the supported safety ceiling')
  }
  return limits
}

/** Count realized render triangles while preserving the legacy convex-fan definition. */
function generationTriangleCount(generation: AnyFractureGeneration): number {
  if (generation.schemaVersion === 1) {
    return generation.fragments.reduce((sum, fragment) => sum + Math.max(0, fragment.polygon.length - 2), 0)
  }
  return generation.fragments.reduce((sum, fragment) => sum + fragment.geometry.topology.triangleIndices.length / 3, 0)
}

/** Start with the two bytes of an empty canonical JSON array. */
const EMPTY_USAGE: FractureGenerationBudgetUsage = Object.freeze({ depth: 0, generations: 0, fragments: 0, triangles: 0, portableBytes: 2 })

/** Measure exact portable usage for one ordered array of realized manifests. */
export function measureFractureGenerationUsage(generations: readonly AnyFractureGeneration[]): FractureGenerationBudgetUsage {
  return generations.reduce(appendFractureGenerationUsage, EMPTY_USAGE)
}

/** Add a manifest without retaining or transmitting the rest of its family.
 * Individual canonical JSON UTF-8 bytes plus array delimiters are exactly the
 * full array encoding used by existing hierarchy hashes. */
export function appendFractureGenerationUsage(
  previous: FractureGenerationBudgetUsage, generation: AnyFractureGeneration,
): FractureGenerationBudgetUsage {
  return {
    depth: Math.max(previous.depth, generation.generationIndex),
    generations: previous.generations + 1,
    fragments: previous.fragments + generation.fragments.length,
    triangles: previous.triangles + generationTriangleCount(generation),
    portableBytes: previous.portableBytes + new TextEncoder().encode(canonicalJson(generation)).byteLength
      + (previous.generations ? 1 : 0),
  }
}

/** Reject an oversized published family or detached candidate budget. */
export function assertFractureGenerationUsage(
  usage: FractureGenerationBudgetUsage,
  limits: FractureGenerationBudgetLimits = DEFAULT_FRACTURE_GENERATION_BUDGETS,
): void {
  const exceeded = usage.depth > limits.maxDepth ? 'depth'
    : usage.generations > limits.maxGenerations ? 'generation count'
      : usage.fragments > limits.maxFragments ? 'fragment count'
        : usage.triangles > limits.maxTriangles ? 'triangle count'
          : usage.portableBytes > limits.maxPortableBytes ? 'portable byte count'
            : undefined
  if (exceeded) throw new RangeError(`Fracture hierarchy ${exceeded} budget exceeded`)
}
