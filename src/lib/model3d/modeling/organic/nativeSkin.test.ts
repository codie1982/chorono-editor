import { describe, expect, it } from 'vitest'
import { Matrix4, Vector3 } from 'three'
import { applyNativeSkin } from './applyNativeSkin'
import { primitiveMeshSnapshot } from '../poly/meshSnapshot'
import { meshUvSource } from '../../uv/meshUvSource'
import { createNativeSkin, rebindNativeSkin, autoNativeWeights, setNativeInfluence } from './nativeSkinBinding'
import { assertNativeSkinSource, nativeBoneMatrices, type NativeSkinSource, zeroBoneTransform } from './nativeSkinSource'
import { SkinModifier } from '../stack/SkinModifier'
import { SubdivisionModifier, defaultSubdivisionSettings } from '../stack/SubdivisionModifier'
import type { PolyStage } from '../stack/polyStackSource'
const input = (): PolyStage => { const mesh = primitiveMeshSnapshot({ kind: 'box', width: 1, height: 2, depth: 1 }), uv = meshUvSource(mesh); return { mesh, uv: { ...uv, channels: [...uv.channels, { ...structuredClone(uv.channels[0]), id: 'uv_second', name: 'UV1', set: 1 }] }, faceSlots: {}, mask: null } }
const skin = (source: NativeSkinSource, rest: PolyStage) => new SkinModifier({ id: 'skin', type: 'skin', version: 1, enabled: true, settings: { source } }).execute(rest, {})
const rotate = (s: NativeSkinSource, boneId: string, degrees: number): NativeSkinSource => ({ ...s, bones: s.bones.map(b => b.id !== boneId ? b : { ...b, poseDelta: { ...b.poseDelta, rotation: { x: 0, y: 0, z: degrees } } }) })

describe('Q1-O rigid native skeleton, LBS weights and bind-space corrective trial', () => {
  it('rest is exact identity; root rigid pose equals one matrix and applies common object/world placement once', () => {
    const rest = input(), source = createNativeSkin(rest.mesh), before = JSON.stringify(source)
    expect(skin(source, rest)).toBe(rest)
    const posed = rotate(source, 'bone_root', 35), result = skin(posed, rest), j = nativeBoneMatrices(posed.bones).get('bone_root')!, matrix = j.clone().multiply(new Matrix4().fromArray(source.bind.inverseBind.bone_root))
    const world = new Matrix4().makeTranslation(3, 4, 5).scale(new Vector3(2, 2, 2))
    rest.mesh.vertices.forEach((v, i) => {
      const expected = new Vector3(v.position.x, v.position.y, v.position.z).applyMatrix4(matrix), actual = result.mesh.vertices[i].position
      expect(new Vector3(actual.x, actual.y, actual.z).distanceTo(expected)).toBeLessThan(1e-12)
      expect(new Vector3(actual.x, actual.y, actual.z).applyMatrix4(world).distanceTo(expected.applyMatrix4(world))).toBeLessThan(1e-12)
    })
    expect(result.uv).toBe(rest.uv); expect(result.mesh.edges).toBe(rest.mesh.edges)
    expect(JSON.stringify(source)).toBe(before)
    expect(skin({ ...posed, bones: [...posed.bones].reverse() }, rest)).toEqual(result)
  })
  it('auto weights normalize≤4 influences, numeric replace conserves1, missing weights stay rest and stale targets reject', () => {
    const rest = input(), s = autoNativeWeights(rest.mesh, createNativeSkin(rest.mesh)); assertNativeSkinSource(s)
    expect(Object.values(s.weights).every(w => w.length <= 4 && Math.abs(w.reduce((n, p) => n + p.weight, 0) - 1) < 1e-12)).toBe(true)
    const weights = setNativeInfluence([{ boneId: 'bone_root', weight: 1 }], s.bones, 'bone_root', .25)
    expect(weights).toEqual([{ boneId: 'bone_root', weight: .25 }, { boneId: 'bone_tip', weight: .75 }])
    const id = rest.mesh.vertices[0].id, unweighted = { ...rotate(s, 'bone_root', 20), weights: Object.fromEntries(Object.entries(s.weights).filter(([key]) => key !== id)) }
    expect(skin(unweighted, rest).mesh.vertices[0].position).toEqual(rest.mesh.vertices[0].position)
    expect(() => skin({ ...s, weights: { ...s.weights, missing: weights } }, rest)).toThrow('Rebind')
    expect(() => assertNativeSkinSource({ ...s, weights: { v0: [{ boneId: 'bone_root', weight: .2 }] } })).toThrow('normalized')
    expect(() => setNativeInfluence(weights, s.bones, 'bone_root', NaN)).toThrow()
  })
  it('keeps rest/bind/pose separate and refuses topology/rest change until explicit rebind; source IBM survives read', () => {
    const rest = input(), source = createNativeSkin(rest.mesh), changed = { ...source, bones: source.bones.map(b => b.id !== 'bone_tip' ? b : { ...b, restLocal: { ...b.restLocal, position: { x: .1, y: 1, z: 0 } } }) }
    expect(() => skin(changed, rest)).toThrow('Rebind')
    const rebound = rebindNativeSkin(rest.mesh, rotate(changed, 'bone_root', 10)); expect(rebound.bones.every(b => JSON.stringify(b.poseDelta) === JSON.stringify(zeroBoneTransform()))).toBe(true)
    expect(skin(rebound, rest)).toBe(rest)
    const subdivided = new SubdivisionModifier({ id: 'sub', type: 'subdivision', version: 1, enabled: true, settings: { ...defaultSubdivisionSettings } }).execute(rest, {})
    expect(() => skin(source, subdivided)).toThrow('Rebind')
    const movedBind = { ...source, bind: { ...source.bind, inverseBind: { ...source.bind.inverseBind, bone_root: new Matrix4().makeTranslation(1, 0, 0).toArray() } } }
    assertNativeSkinSource(movedBind); const opened = JSON.parse(JSON.stringify(movedBind)); expect(opened.bind.inverseBind).toEqual(movedBind.bind.inverseBind)
    expect(skin(opened, rest).mesh.vertices[0].position.x).toBeCloseTo(rest.mesh.vertices[0].position.x + 1)
    expect(() => assertNativeSkinSource({ ...source, bones: source.bones.map(b => ({ ...b, parentId: b.id })) })).toThrow('cycle')
    expect(() => assertNativeSkinSource({ ...source, bind: { ...source.bind, inverseBind: { ...source.bind.inverseBind, bone_root: new Matrix4().makeScale(0, 1, 1).toArray() } } })).toThrow('rigid')
  })
  it('adds relative morphs before Skin and uses explicit local-angle corrective drivers', () => {
    const rest = input(), source = createNativeSkin(rest.mesh), id = rest.mesh.vertices[0].id
    const morph = { id: 'morph_a', name: 'Corrective', space: 'bind' as const, weight: 1, deltas: { [id]: { x: .1, y: 0, z: 0 } } }
    const posed = rotate({ ...source, morphs: [morph] }, 'bone_root', 30), result = skin(posed, rest)
    const p = rest.mesh.vertices[0].position, expected = new Vector3(p.x + .1, p.y, p.z).applyMatrix4(nativeBoneMatrices(posed.bones).get('bone_root')!.clone().multiply(new Matrix4().fromArray(source.bind.inverseBind.bone_root)))
    expect(new Vector3(...Object.values(result.mesh.vertices[0].position)).distanceTo(expected)).toBeLessThan(1e-12)
    const driven = { ...source, morphs: [{ ...morph, driver: { boneId: 'bone_tip', axis: 'z' as const, from: 0, to: 90 } }] }
    expect(skin(driven, rest)).toBe(rest)
    expect(skin(rotate(driven, 'bone_tip', 90), rest).mesh.vertices[0].position.x).toBeCloseTo(p.x + .1)
    expect(skin({ ...source, morphs: [morph, { ...morph, id: 'morph_b' }] }, rest).mesh.vertices[0].position.x).toBeCloseTo(p.x + .2)

  })
})

const rest = () => primitiveMeshSnapshot({ kind: 'box', width: 1, height: 2, depth: 1 })

/** Move the edited bone in its parent-local frame with the remaining source intact. */
function rotateMeshSkin(source: NativeSkinSource, id: string, z: number): NativeSkinSource {
  return { ...source, bones: source.bones.map(bone => bone.id === id
    ? { ...bone, poseDelta: { ...bone.poseDelta, rotation: { x: 0, y: 0, z } } } : bone) }
}

describe('native Skin moved into Animation', () => {
  it('preserves rest geometry, then applies the expected rigid rotation before world placement', () => {
    const mesh = rest(), source = createNativeSkin(mesh)
    expect(applyNativeSkin(mesh, source)).toBe(mesh)
    const posed = applyNativeSkin(mesh, rotateMeshSkin(source, 'bone_root', 90))
    expect(posed.edges).toBe(mesh.edges)
    expect(posed.faces.map(face => face.corners.map(corner => corner.uv))).toEqual(mesh.faces.map(face => face.corners.map(corner => corner.uv)))
    for (const [i, { position }] of Array.from(mesh.vertices.entries())) {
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
    const posed = applyNativeSkin(mesh, rotateMeshSkin(rotateMeshSkin(source, 'bone_tip', 90), 'bone_root', 90))
    const point = posed.vertices[0].position
    expect(point.x).toBeCloseTo(-vertex.position.y - 1, 12)
    expect(point.y).toBeCloseTo(vertex.position.x + .1 - 1, 12)
  })
})
