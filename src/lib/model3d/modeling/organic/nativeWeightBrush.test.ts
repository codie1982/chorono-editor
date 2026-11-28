import { describe, expect, it } from 'vitest'
import { primitiveMeshSnapshot } from '../poly/meshSnapshot'
import { createNativeSkin, rebindNativeSkin, setNativeInfluence } from './nativeSkinBinding'
import { assertNativeSkinSource } from './nativeSkinSource'
import { collectSkinFalloffs, defaultNativeWeightBrush, paintNativeWeights } from './nativeWeightBrush'

const mesh = primitiveMeshSnapshot({ kind: 'plane', width: 2, depth: 2 })
const [first, second] = mesh.vertices.map(vertex => vertex.id)
const root = 'bone_root', tip = 'bone_tip'
const brush = defaultNativeWeightBrush

describe('native Weight Paint', () => {
  it('combines swept falloffs by logical vertex ID and never accumulates the same stroke twice', () => {
    const cursor = { x: 0, y: 0 }
    const middle = { x: 30, y: 0 }
    const far = { x: 60, y: 0 }
    const points = [{ id: first, x: 20, y: 6 }, { id: first, x: 20, y: 6 }, { id: second, x: 20, y: 40 }]
    const single = new Map<string, number>(), split = new Map<string, number>()
    collectSkinFalloffs(points, single, cursor, far, { ...brush, radius: 12 })
    collectSkinFalloffs(points, split, cursor, middle, { ...brush, radius: 12 })
    collectSkinFalloffs(points, split, middle, far, { ...brush, radius: 12 })
    expect(Array.from(single)).toEqual([[first, .5]])
    expect(split).toEqual(single)
    const base = createNativeSkin(mesh), next = paintNativeWeights(base, mesh, tip, brush, split)
    expect(next.weights[first]).toEqual([{ boneId: tip, weight: .125 }, { boneId: root, weight: .875 }])
    expect(next.weights[second]).toBe(base.weights[second])
    expect(base.weights[first]).toEqual([{ boneId: root, weight: 1 }])
  })

  it('respects locked values for numeric edits and brush budgets', () => {
    const base = createNativeSkin(mesh)
    const spare = { ...base.bones[1], id: 'spare' }
    const weights = [{ boneId: root, weight: .4 }, { boneId: tip, weight: .2 }, { boneId: spare.id, weight: .4 }]
    const locked = rebindNativeSkin(mesh, { ...base, bones: [...base.bones, spare], lockedBoneIds: [root],
      weights: { ...base.weights, [first]: weights } })
    expect(() => setNativeInfluence(weights, locked.bones, root, .2, new Set([root]))).toThrow(/Unlock/)
    expect(() => paintNativeWeights(locked, mesh, root, brush, new Map([[first, 1]]))).toThrow(/Unlock/)
    const next = paintNativeWeights(locked, mesh, tip, { ...brush, value: 1 }, new Map([[first, 1]]))
    expect(next.weights[first]).toEqual([{ boneId: tip, weight: .6 }, { boneId: root, weight: .4 }])
    expect(next.lockedBoneIds).toBe(locked.lockedBoneIds)
    assertNativeSkinSource(next)
  })

  it('subtracts or replaces a scalar and smooths from one unmodified neighbor snapshot', () => {
    const base = createNativeSkin(mesh)
    const weighted = { ...base, weights: { ...base.weights, [first]: [{ boneId: tip, weight: 1 }] } }
    const region = new Map([[first, .5]])
    expect(paintNativeWeights(weighted, mesh, tip, { ...brush, mode: 'subtract', value: .5 }, region).weights[first][0].weight).toBe(.75)
    expect(paintNativeWeights(weighted, mesh, tip, { ...brush, mode: 'replace', value: 0 }, region).weights[first][0].weight).toBe(.5)
    const smooth = paintNativeWeights(weighted, mesh, tip, { ...brush, mode: 'smooth', value: 1 },
      new Map([[first, 1], [second, 1]]))
    expect(smooth.weights[first]).toEqual([{ boneId: root, weight: 1 }])
    expect(smooth.weights[second].find(item => item.boneId === tip)?.weight).toBe(.5)
  })
})
