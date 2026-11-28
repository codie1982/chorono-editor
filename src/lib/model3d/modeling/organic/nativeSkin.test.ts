import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { applyNativeSkin } from './applyNativeSkin'
import { autoNativeWeights, createNativeSkin, rebindNativeSkin, setNativeInfluence } from './nativeSkinBinding'
import type { NativeSkinSource } from './nativeSkinSource'
import { primitiveMeshSnapshot } from '../poly/meshSnapshot'

const rest = () => primitiveMeshSnapshot({ kind: 'box', width: 1, height: 2, depth: 1 })

/** Move the edited bone in its parent-local frame with the remaining source intact. */
function rotate(source: NativeSkinSource, id: string, z: number): NativeSkinSource {
  return { ...source, bones: source.bones.map(bone => bone.id === id
    ? { ...bone, poseDelta: { ...bone.poseDelta, rotation: { x: 0, y: 0, z } } } : bone) }
}

describe('native Skin moved into Animation', () => {
  it('preserves rest geometry, then applies the expected rigid rotation before world placement', () => {
    const mesh = rest(), source = createNativeSkin(mesh)
    expect(applyNativeSkin(mesh, source)).toBe(mesh)
    const posed = applyNativeSkin(mesh, rotate(source, 'bone_root', 90))
    expect(posed.edges).toBe(mesh.edges)
    expect(posed.faces.map(face => face.corners.map(corner => corner.uv))).toEqual(mesh.faces.map(face => face.corners.map(corner => corner.uv)))
    for (const [i, { position }] of mesh.vertices.entries()) {
      const p = posed.vertices[i].position
      // Root is at (0,-1,0) because Y is the longest extent.
      expect(new Vector3(p.x, p.y, p.z).distanceTo(new Vector3(-position.y - 1, position.x - 1, position.z))).toBeLessThan(1e-12)
    }
  })

  it('reuses proportional weight replacement and requires explicit rest or topology rebind', () => {
    const mesh = rest(), source = autoNativeWeights(mesh, createNativeSkin(mesh))
    for (const weights of Object.values(source.weights))
      expect(weights.reduce((sum, entry) => sum + entry.weight, 0)).toBeCloseTo(1, 12)
    expect(setNativeInfluence([{ boneId: 'bone_root', weight: 1 }], source.bones, 'bone_root', .3)).toEqual([
      { boneId: 'bone_root', weight: .3 }, { boneId: 'bone_tip', weight: .7 },
    ])
    const changed = { ...source, bones: source.bones.map(bone => bone.id === 'bone_tip' ? { ...bone, parentId: null } : bone) }
    expect(() => applyNativeSkin(mesh, changed)).toThrow(/Rebind/)
    expect(applyNativeSkin(mesh, rebindNativeSkin(mesh, changed))).toBe(mesh)
    expect(() => applyNativeSkin(primitiveMeshSnapshot({ kind: 'plane', width: 1, depth: 1 }), source)).toThrow(/topology/)
    const cycle = { ...source, bones: source.bones.map(bone => bone.id === 'bone_root' ? { ...bone, parentId: 'bone_tip' } : bone) }
    expect(() => rebindNativeSkin(mesh, cycle)).toThrow(/cycle/)
  })

  it('applies a local-angle corrective in bind space before evaluating Skin', () => {
    const mesh = rest(), base = createNativeSkin(mesh), [vertex] = mesh.vertices
    const source: NativeSkinSource = { ...base, morphs: [{
      id: 'elbow', name: 'Elbow', weight: 1, space: 'bind', deltas: { [vertex.id]: { x: .1, y: 0, z: 0 } },
      driver: { boneId: 'bone_tip', axis: 'z', from: 0, to: 90 },
    }] }
    expect(applyNativeSkin(mesh, source)).toBe(mesh)
    const posed = applyNativeSkin(mesh, rotate(rotate(source, 'bone_tip', 90), 'bone_root', 90))
    const point = posed.vertices[0].position
    expect(point.x).toBeCloseTo(-vertex.position.y - 1, 12)
    expect(point.y).toBeCloseTo(vertex.position.x + .1 - 1, 12)
  })
})
