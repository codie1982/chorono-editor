import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { edgeLoopCentroid, closedEdgeLoops } from '../poly/closedEdgeLoops'
import { primitiveMeshSnapshot } from '../poly/meshSnapshot'
import { applyNativeSkin } from './applyNativeSkin'
import { assignNativeFkHelpers, nativeFkTargets, rotateNativeFkHelper } from './nativeFkHelpers'
import { nativeLoopChain } from './nativeLoopChain'
import { autoNativeWeights, createNativeSkin } from './nativeSkinBinding'
import { assertNativeSkinSource, nativeBoneMatrices } from './nativeSkinSource'

const mesh = primitiveMeshSnapshot({ kind: 'sphere', radius: 1 })
const loops = Array.from(new Set(closedEdgeLoops(mesh).values())).sort((a, b) => b.center.y - a.center.y)
const ids = ['arm', 'forearm'] as const

describe('native bone chains from edge loops', () => {
  it('enumerates stable authored loops and caps without crossing poles or face diagonals', () => {
    expect(loops).toHaveLength(15)
    expect(loops.every(loop => loop.vertexIds.length === 24)).toBe(true)
    expect(loops[0].center.y).toBeCloseTo(Math.cos(Math.PI / 16), 12)
    const cylinder = primitiveMeshSnapshot({ kind: 'cylinder', radius: 1, height: 2 })
    expect(Array.from(new Set(closedEdgeLoops(cylinder).values())).map(loop => loop.center.y).sort()).toEqual([-1, 1])
    expect(closedEdgeLoops(primitiveMeshSnapshot({ kind: 'box', width: 1, height: 1, depth: 1 })).size).toBe(0)
  })

  it('finds the area center with uneven samples on a rotated section and rejects collapsed sections', () => {
    const points = [[0, 0], [.01, 0], [.05, 0], [4, 0], [4, 2], [0, 2]].map(([x, u]) => ({ x, y: 7 + u / Math.sqrt(2), z: 5 + u / Math.sqrt(2) }))
    for (const list of [points, [...points].reverse()]) {
      const center = edgeLoopCentroid(list)!
      expect(center.x).toBeCloseTo(2, 12)
      expect(center.y).toBeCloseTo(7 + 1 / Math.sqrt(2), 12)
      expect(center.z).toBeCloseTo(5 + 1 / Math.sqrt(2), 12)
    }
    expect(edgeLoopCentroid(points.slice(0, 4))).toBeUndefined()
  })

  it('keeps all three authored centers for a bent arm and rejects shared loops', () => {
    const Shoulder = loops[2], Elbow = loops[7], Wrist = { ...loops[12], center: { x: .27, y: -.3, z: .31 } }
    const source = nativeLoopChain(mesh, { Shoulder, Elbow, Wrist }, ids)
    expect(source.bones.map(b => b.parentId)).toEqual([null, 'arm'])
    const rest = nativeBoneMatrices(source.bones, false)
    for (const [boneId, length, loop] of [
      ['arm', 0, Shoulder], ['forearm', 0, Elbow], ['forearm', source.bones[1].displayLength, Wrist],
    ] as const) {
      const { x, y, z } = loop.center
      expect(new Vector3(0, length, 0).applyMatrix4(rest.get(boneId)!).distanceTo(new Vector3(x, y, z))).toBeLessThan(1e-10)
    }
    expect(applyNativeSkin(mesh, source)).toBe(mesh)
    expect(() => nativeLoopChain(mesh, { Shoulder, Elbow, Wrist: Elbow }, ids)).toThrow(/share vertices/)
  })

  it('persists FK bindings, drives the registered bones and preserves existing Skin when adding a branch', () => {
    const selected = { Shoulder: loops[2], Elbow: loops[7], Wrist: loops[12] }
    const initial = createNativeSkin(mesh)
    const bound = assignNativeFkHelpers(initial, nativeFkTargets(initial, 'bone_root', true), true)
    const posed = rotateNativeFkHelper(bound, 'bone_root', 'z', 30)
    const source = nativeLoopChain(mesh, selected, ids, posed)
    expect(source.bones.slice(0, 2)).toEqual(posed.bones)
    expect(source.weights).toBe(posed.weights)
    expect(source.bind.inverseBind.bone_root).toEqual(posed.bind.inverseBind.bone_root)
    expect(applyNativeSkin(mesh, source).vertices).toEqual(applyNativeSkin(mesh, posed).vertices)
    const chain = nativeLoopChain(mesh, selected, ids)
    const weighted = autoNativeWeights(mesh, assignNativeFkHelpers(chain, ids, true))
    const saved: unknown = JSON.parse(JSON.stringify(rotateNativeFkHelper(weighted, 'forearm', 'x', 45)))
    assertNativeSkinSource(saved)
    expect(saved.fkHelperBoneIds).toEqual(ids)
    expect(applyNativeSkin(mesh, saved).vertices).not.toEqual(mesh.vertices)
    const removed = assignNativeFkHelpers(saved, ['forearm'], false)
    expect(removed.bones).toBe(saved.bones)
    expect(removed.fkHelperBoneIds).toEqual(['arm'])
    expect(() => assertNativeSkinSource({ ...source, fkHelperBoneIds: ['missing'] })).toThrow(/FK helper/)
  })
})
