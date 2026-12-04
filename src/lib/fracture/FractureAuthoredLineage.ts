import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import type {
  AnyFractureGeneration, FractureGenerationBudgetUsage, FractureRegionGeneration,
} from '@/lib/types/fracture'
import {
  appendFractureGenerationUsage, assertFractureGenerationUsage, DEFAULT_FRACTURE_GENERATION_BUDGETS,
  FractureGenerationHierarchyCompiler, measureFractureGenerationUsage,
} from './FractureGenerationHierarchyCompiler'
import { FractureRegionManifestValidator } from './FractureRegionManifestValidator'

type AuthoredRegion = FractureRegionGeneration & {
  readonly geometryAuthoring: NonNullable<FractureRegionGeneration['geometryAuthoring']>
}
type AuthoredParent = NonNullable<AuthoredRegion['geometryAuthoring']['lineage']>

/** Compact immutable source of truth for a detached child preview worker. */
export interface FractureAuthoredLineageCapture {
  readonly lineage: AuthoredParent
  readonly generationIndex: number
  readonly pastFamilyUsage: FractureGenerationBudgetUsage
  readonly familyFingerprint: string
}

interface AuthoredFamilyIndex {
  readonly families: readonly AuthoredRegion[][]
  readonly byGeneration: ReadonlyMap<string, AuthoredRegion[]>
  readonly dividedFragments: ReadonlySet<string>
}

/** Read the ordered static forest. Solver-owned manifests retain their own
 * hierarchy and are never adopted as static ancestors. */
function indexAuthoredFamilies(generations: readonly AnyFractureGeneration[]): AuthoredFamilyIndex {
  const families: AuthoredRegion[][] = []
  const byGeneration = new Map<string, AuthoredRegion[]>()
  const dividedFragments = new Set<string>()
  const fragmentOwners = new Map<string, AnyFractureGeneration>()
  generations.forEach(generation => {
    generation.fragments.forEach(fragment => {
      const earlierOwner = fragmentOwners.get(fragment.id)
      if (earlierOwner && (isAuthoredRegion(generation) || isAuthoredRegion(earlierOwner))) {
        throw new Error('Duplicate authored fracture fragment id')
      }
      fragmentOwners.set(fragment.id, generation)
    })
  })
  generations.forEach(generation => {
    if (!isAuthoredRegion(generation)) return
    const { lineage } = generation.geometryAuthoring
    const family = lineage ? byGeneration.get(lineage.parentGenerationId) : []
    if (!family || byGeneration.has(generation.generationId)) {
      throw new Error('Invalid authored fracture family order or parent generation')
    }
    if (lineage) {
      if (dividedFragments.has(lineage.parentFragmentId)) throw new Error('Authored fracture fragment is already divided')
      dividedFragments.add(lineage.parentFragmentId)
    } else {
      if (fragmentOwners.has(generation.source.ownerId)) throw new Error('An authored fracture root cannot own a generated source')
      families.push(family)
    }
    family.push(generation)
    byGeneration.set(generation.generationId, family)
  })
  return { families, byGeneration, dividedFragments }
}

/** Identify independently applied region topology using its versioned manifest field. */
function isAuthoredRegion(generation: AnyFractureGeneration): generation is AuthoredRegion {
  return generation.schemaVersion === 2 && Boolean(generation.geometryAuthoring)
}

/** Validate static families after the portable reader verifies each manifest.
 * Families are bounded separately and lineage names an exact earlier owner. */
export function assertFractureAuthoredFamilies(generations: readonly AnyFractureGeneration[]): void {
  const compiler = new FractureGenerationHierarchyCompiler()
  indexAuthoredFamilies(generations).families.forEach(family => compiler.compileValidated(family))
}

/** Capture the cumulative usage and identity of a committed authored source's
 * family. Nonfragment layers can start a root. Old simulation-owned fragments
 * and pieces that already have a child cannot start a static division. */
export function captureFractureAuthoredLineage(
  generations: readonly AnyFractureGeneration[], sourceFragmentId: string,
): FractureAuthoredLineageCapture | undefined {
  const parent = generations.find(generation => generation.fragments.some(fragment => fragment.id === sourceFragmentId))
  if (!parent) return undefined
  if (!isAuthoredRegion(parent)) {
    throw new Error('Secondary fracture requires a fragment from applied geometry')
  }
  const index = indexAuthoredFamilies(generations)
  if (index.dividedFragments.has(sourceFragmentId)) throw new Error('Authored fracture fragment is already divided')
  const family = index.byGeneration.get(parent.generationId)
  if (!family) throw new Error('Authored fracture family is missing')
  const generationIndex = parent.generationIndex + 1
  if (generationIndex > DEFAULT_FRACTURE_GENERATION_BUDGETS.maxDepth) {
    throw new RangeError('Fracture hierarchy depth budget exceeded')
  }
  return Object.freeze({
    generationIndex,
    lineage: Object.freeze({ parentGenerationId: parent.generationId, parentFragmentId: sourceFragmentId }),
    pastFamilyUsage: new FractureGenerationHierarchyCompiler().compileValidated(family).usage,
    familyFingerprint: hashCanonicalRecords('authored-fracture-family-v1', family.map(generation =>
      canonicalJson([generation.generationId, generation.topologyHash]))),
  })
}

/** Check realized child cost in the worker without receiving ancestor geometry.
 * Parent ownership is then verified again against the live document at Apply. */
export function assertFractureAuthoredCandidateBudget(
  candidate: FractureRegionGeneration, capture?: FractureAuthoredLineageCapture,
): void {
  new FractureRegionManifestValidator().validate(candidate)
  const lineage = candidate.geometryAuthoring?.lineage
  if (!candidate.geometryAuthoring || candidate.generationIndex !== (capture?.generationIndex ?? 0)
    || lineage?.parentGenerationId !== capture?.lineage.parentGenerationId
    || lineage?.parentFragmentId !== capture?.lineage.parentFragmentId) {
    throw new Error('Authored fracture candidate lineage does not match its captured source')
  }
  const usage = capture
    ? appendFractureGenerationUsage(capture.pastFamilyUsage, candidate)
    : measureFractureGenerationUsage([candidate])
  assertFractureGenerationUsage(usage)
}

/** Re-admit the candidate against current document ownership before any layers
 * or undo history change. Changes anywhere in the same family stale a preview. */
export function validateFractureAuthoredPublication(
  generations: readonly AnyFractureGeneration[], candidate: FractureRegionGeneration, capture?: FractureAuthoredLineageCapture,
): void {
  const live = captureFractureAuthoredLineage(generations, candidate.source.ownerId)
  if (canonicalJson(live ?? null) !== canonicalJson(capture ?? null)) {
    throw new Error('Authored fracture family changed. Preview the fracture again.')
  }
  assertFractureAuthoredCandidateBudget(candidate, live)
  if (generations.some(generation => generation.generationId === candidate.generationId)) {
    throw new Error('An authored fracture generation with this id already exists')
  }
  const next = [...generations, candidate]
  const family = indexAuthoredFamilies(next).byGeneration.get(candidate.generationId)
  if (!family) throw new Error('Authored fracture candidate family is missing')
  new FractureGenerationHierarchyCompiler().compileValidated(family)
}
