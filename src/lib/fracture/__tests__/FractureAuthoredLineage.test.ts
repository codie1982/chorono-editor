import { describe, expect, it } from 'vitest'
import { newImageLayer } from '@/lib/defaults'
import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'
import { assertPhysicsSceneData } from '@/lib/physics/PhysicsSceneValidation'
import type { AnyFractureGeneration, FractureRegionGeneration } from '@/lib/types/fracture'
import {
  assertFractureAuthoredCandidateBudget, captureFractureAuthoredLineage,
  validateFractureAuthoredPublication,
} from '../FractureAuthoredLineage'
import { DEFAULT_FRACTURE_GENERATION_BUDGETS, FractureGenerationHierarchyCompiler } from '../FractureGenerationHierarchyCompiler'
import { hashFractureRegionGeneration } from '../FractureManifestHash'
import { generateFracturePattern } from '../FracturePatternGenerator'
import { FractureSourceRegionCompiler } from '../FractureSourceRegionCompiler'
import { VoronoiFractureGenerator } from '../VoronoiFractureGenerator'

const pattern = { schemaVersion: 1, kind: 'grid', rows: 1, columns: 2, angleDeg: 0 } as const
const sourceRegion = new FractureSourceRegionCompiler().compile(newImageLayer('fracture-source', 120, 80))

/** Use completed regional geometry, then set the authoritative lineage header. */
function authored(id: string, sourceOwnerId: string, parent?: FractureRegionGeneration): FractureRegionGeneration {
  const root = generateFracturePattern({
    generationId: id, sourceOwnerId, sourceRegion, pattern, seed: 42,
    geometryAuthoring: { schemaVersion: 1, sourceFingerprint: '0000000000000000', minimumAreaRatio: 0, pattern },
  })
  if (!parent) return root
  return rehash({
    ...root, generationIndex: parent.generationIndex + 1,
    geometryAuthoring: { ...root.geometryAuthoring!, lineage: { parentGenerationId: parent.generationId, parentFragmentId: sourceOwnerId } },
  })
}

/** Keep field provenance self-consistent so graph errors reach the graph validator. */
function rehash({ topologyHash: _oldHash, ...manifest }: FractureRegionGeneration): FractureRegionGeneration {
  return { ...manifest, topologyHash: hashFractureRegionGeneration(manifest) }
}

/** Exercise the actual post-deserialization portable physics guard. */
function validatePortable(fractureGenerations: readonly AnyFractureGeneration[]): void {
  assertPhysicsSceneData(JSON.parse(JSON.stringify({ schemaVersion: 1, rigidBakes: [], fractureGenerations })))
}

describe('portable authored regional fracture families', () => {
  it('captures exact cumulative realized cost while isolating unrelated roots', () => {
    const root = authored('family-a', 'wall')
    const unrelated = authored('family-b', 'window')
    const child = authored('child-l', root.fragments[0].id, root)
    const sibling = authored('child-r', root.fragments[1].id, root)
    const initial = captureFractureAuthoredLineage([root], root.fragments[0].id)
    expect(captureFractureAuthoredLineage([unrelated, root], root.fragments[0].id)).toEqual(initial)
    expect(() => validateFractureAuthoredPublication([unrelated, root], child, initial)).not.toThrow()
    expect(() => validateFractureAuthoredPublication([root, sibling], child, initial)).toThrow(/Preview.*again/)
    const next = captureFractureAuthoredLineage([root, unrelated, child], child.fragments[0].id)
    expect(next?.generationIndex).toBe(2)
    expect(next?.pastFamilyUsage).toEqual({
      depth: 1, generations: 2, fragments: 4, triangles: 12,
      portableBytes: new TextEncoder().encode(canonicalJson([root, child])).byteLength,
    })
    expect(next?.familyFingerprint).not.toBe(initial?.familyFingerprint)
    expect(() => validatePortable([root, unrelated, child, sibling])).not.toThrow()
    expect(() => captureFractureAuthoredLineage([root, child], root.fragments[0].id)).toThrow(/already divided/)
  })

  it('rejects portable orphans, out-of-order children, wrong owners, depth gaps and duplicate divisions', () => {
    const root = authored('root', 'wall')
    const other = authored('other', 'second-wall')
    const child = authored('child', root.fragments[0].id, root)
    const grandchild = authored('grandchild', child.fragments[0].id, child)
    const duplicate = authored('duplicate', root.fragments[0].id, root)
    expect(() => validatePortable([other, root, child, grandchild])).not.toThrow()
    expect(() => validatePortable([root, grandchild, child])).toThrow(/order or parent/)
    expect(() => validatePortable([child])).toThrow(/order or parent/)
    expect(() => validatePortable([root, child, duplicate])).toThrow(/already divided/)
    expect(() => validatePortable([root, rehash({ ...child, generationIndex: 2 })])).toThrow(/lineage/)
    const wrongOwner = rehash({
      ...child, geometryAuthoring: { ...child.geometryAuthoring!, lineage: {
        parentGenerationId: other.generationId, parentFragmentId: root.fragments[0].id,
      } },
    })
    expect(() => validatePortable([root, other, wrongOwner])).toThrow(/lineage/)
  })

  it('retains legacy convex graphs and rejects static adoption of their pieces', () => {
    const legacy = new VoronoiFractureGenerator().generate({
      generationId: 'legacy', sourceOwnerId: 'wall',
      sourcePolygon: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 120 }, { x: 0, y: 120 }],
      fragmentCount: 4, seed: 42,
    })
    const legacyPiece = legacy.fragments[1]
    const solverChild = new VoronoiFractureGenerator().generate({
      generationId: 'solver-child', sourceOwnerId: legacyPiece.id, parentId: legacyPiece.id, generationIndex: 1,
      sourcePolygon: legacyPiece.polygon, fragmentCount: 3, seed: 99,
    })
    expect(() => validatePortable([legacy, solverChild])).not.toThrow()
    expect(() => new FractureGenerationHierarchyCompiler().compile([legacy, solverChild])).not.toThrow()
    expect(() => captureFractureAuthoredLineage([legacy, solverChild], legacyPiece.id)).toThrow(/applied geometry/)
    const unlinkedRoot = authored('misidentified-root', legacyPiece.id)
    expect(() => validatePortable([legacy, unlinkedRoot])).toThrow(/generated source/)
  })

  it.each([
    ['generations', 'maxGenerations', 'generation count'],
    ['fragments', 'maxFragments', 'fragment count'],
    ['triangles', 'maxTriangles', 'triangle count'],
    ['portableBytes', 'maxPortableBytes', 'portable byte count'],
  ] as const)('admits realized child costs only within the shared %s budget', (field, limit, message) => {
    const root = authored('root', 'wall')
    const child = authored('child', root.fragments[0].id, root)
    const capture = captureFractureAuthoredLineage([root], root.fragments[0].id)!
    const exhausted = { ...capture, pastFamilyUsage: { ...capture.pastFamilyUsage, [field]: DEFAULT_FRACTURE_GENERATION_BUDGETS[limit] } }
    expect(() => assertFractureAuthoredCandidateBudget(child, capture)).not.toThrow()
    expect(() => assertFractureAuthoredCandidateBudget(child, exhausted)).toThrow(message)
    expect(() => assertFractureAuthoredCandidateBudget(child)).toThrow(/captured source/)
  })

  it('applies depth three to the portable graph and impending candidate', () => {
    const root = authored('root', 'wall')
    const first = authored('first', root.fragments[0].id, root)
    const second = authored('second', first.fragments[0].id, first)
    const third = authored('third', second.fragments[0].id, second)
    const fourth = authored('fourth', third.fragments[0].id, third)
    const family = [root, first, second, third]
    expect(() => validatePortable(family)).not.toThrow()
    expect(() => validatePortable([...family, fourth])).toThrow(/depth budget/)
    expect(() => captureFractureAuthoredLineage(family, fourth.parentId)).toThrow(/depth budget/)
  })
})
