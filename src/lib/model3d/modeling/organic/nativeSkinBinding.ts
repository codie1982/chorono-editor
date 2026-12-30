import { scaleSkinInfluences } from '../../../animation/skin/skinInfluences'
import { Euler, Line3, Quaternion, Vector3 } from 'three'
import type { MeshSnapshot } from '../poly/meshSnapshot'
import { topologyFingerprint } from '../stack/contracts'
import { compareNativeBoneId, assertNativeSkinSource, nativeBoneMatrices, nativeRestFingerprint, zeroBoneTransform, type NativeBone, type NativeSkinSource, type SkinInfluence } from './nativeSkinSource'

/** Explicit rest binding. Resets pose deltas, captures rigid inverse matrices,
 * rest/topology fingerprints and preserves authored weights/morph deltas.
 * Rest edits never call this implicitly. Topology rebind refuses lost vertex
 * targets instead of guessing an index transfer; user must clear/rebuild them. */
export function rebindNativeSkin(mesh: MeshSnapshot, source: NativeSkinSource): NativeSkinSource {
  return captureNativeBind(mesh, { ...source, bones: source.bones.map(b => ({ ...b, poseDelta: zeroBoneTransform() })) })
}

/** Capture mesh-local inverse binds from rest FK. Existing pose deltas are
 * preserved for structural edits that append a new branch without changing
 * the rest matrices of existing bones. This validates the full source. */
export function captureNativeBind(mesh: MeshSnapshot, source: NativeSkinSource): NativeSkinSource {
  const { bones } = source, matrices = nativeBoneMatrices(bones, false)
  const vertices = new Set(mesh.vertices.map(v => v.id))
  if (Object.keys(source.weights).some(id => !vertices.has(id)) || source.morphs.some(m => Object.keys(m.deltas).some(id => !vertices.has(id)))) throw new Error('Needs Rebind: remove or transfer lost weight/morph targets explicitly.')
  const result: NativeSkinSource = { ...source, bones, bind: { inputFingerprint: topologyFingerprint(mesh), restFingerprint: nativeRestFingerprint(bones), inverseBind: Object.fromEntries(bones.map(b => [b.id, matrices.get(b.id)!.clone().invert().toArray().map(v => v === 0 ? 0 : v)])) } }
  assertNativeSkinSource(result); return result
}

/** Small two-bone rest fixture along the longest mesh-local bbox axis (Y wins
 * ties). Bone IDs are object-local and stable. All vertices initially follow
 * root exactly; auto distance weights are a separate explicit action. */
export function createNativeSkin(mesh: MeshSnapshot): NativeSkinSource {
  const points = mesh.vertices.map(v => v.position), axes = ['y', 'z', 'x'] as const
  const min = { x: Math.min(...points.map(p => p.x)), y: Math.min(...points.map(p => p.y)), z: Math.min(...points.map(p => p.z)) }, max = { x: Math.max(...points.map(p => p.x)), y: Math.max(...points.map(p => p.y)), z: Math.max(...points.map(p => p.z)) }
  const axis = [...axes].sort((a, b) => (max[b] - min[b]) - (max[a] - min[a]))[0], length = max[axis] - min[axis]
  if (length < 1e-6) throw new Error('Native Skin needs a nondegenerate mesh extent.')
  const direction = new Vector3(); direction[axis] = 1
  const e = new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction), 'XYZ'), position = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 }; position[axis] = min[axis]
  const bones: NativeBone[] = [
    { id: 'bone_root', name: 'Root', parentId: null, restLocal: { position, rotation: { x: e.x === 0 ? 0 : e.x * 180 / Math.PI, y: e.y === 0 ? 0 : e.y * 180 / Math.PI, z: e.z === 0 ? 0 : e.z * 180 / Math.PI } }, poseDelta: zeroBoneTransform(), displayLength: length / 2, deform: true },
    { id: 'bone_tip', name: 'Tip', parentId: 'bone_root', restLocal: { position: { x: 0, y: length / 2, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }, poseDelta: zeroBoneTransform(), displayLength: length / 2, deform: true },
  ]
  return rebindNativeSkin(mesh, { version: 1, bones, bind: { inputFingerprint: '', restFingerprint: '', inverseBind: {} }, weights: Object.fromEntries(mesh.vertices.map(v => [v.id, [{ boneId: 'bone_root', weight: 1 }]])), morphs: [] })
}

/** Seed normalized weights from rest bone segments using inverse squared
 * distance. Closest4 deform bones, stable ID ties, exact contact chooses one.
 * Local metres; no anatomy/geodesic guarantee. Explicit action overwrites all
 * current weights; Undo retains them. Does not change bind matrices/pose. */
export function autoNativeWeights(mesh: MeshSnapshot, source: NativeSkinSource): NativeSkinSource {
  if (source.lockedBoneIds?.length) throw new Error('Unlock the Skin bones before replacing all weights.')
  const matrices = nativeBoneMatrices(source.bones, false), deform = source.bones.filter(b => b.deform)
  if (!deform.length) throw new Error('Choose at least one deform bone.')
  const segments = deform.map(b => { const matrix = matrices.get(b.id)!; return { id: b.id, line: new Line3(new Vector3().setFromMatrixPosition(matrix), new Vector3(0, b.displayLength, 0).applyMatrix4(matrix)) } })
  const weights = Object.fromEntries(mesh.vertices.map(v => {
    const p = new Vector3(v.position.x, v.position.y, v.position.z)
    const nearest = segments.map(s => ({ boneId: s.id, distance: s.line.closestPointToPoint(p, true, new Vector3()).distanceToSquared(p) })).sort((a, b) => a.distance - b.distance || compareNativeBoneId(a.boneId, b.boneId)).slice(0, 4)
    if (nearest[0].distance < 1e-16) return [v.id, [{ boneId: nearest[0].boneId, weight: 1 }]]
    const raw = nearest.map(n => ({ boneId: n.boneId, weight: 1 / Math.max(1e-12, n.distance) })), sum = raw.reduce((n, w) => n + w.weight, 0)
    return [v.id, raw.map(w => ({ ...w, weight: w.weight / sum }))]
  }))
  return { ...source, weights }
}

/** Replace one influence and normalize unlocked weights proportionally.
 * Locked entries retain their exact weight and take priority within the four
 * influence limit. The native profile retains its deterministic fallback
 * deform bone and strongest-free-influences policy. */
export function setNativeInfluence(weights: readonly SkinInfluence[], bones: readonly Pick<NativeBone, "id"|"deform">[], boneId: string,
  weight: number, locked: ReadonlySet<string> = new Set()): SkinInfluence[] {
  if (!Number.isFinite(weight) || weight < 0 || weight > 1 || !bones.some(bone => bone.id === boneId && bone.deform))
    throw new Error('Choose a deform bone and a weight from 0 to 1.')
  if (locked.has(boneId)) throw new Error('Unlock the active Skin bone before editing.')
  const fixed = weights.filter(item => locked.has(item.boneId))
  const fixedTotal = fixed.reduce((sum, item) => sum + item.weight, 0)
  if (fixedTotal + weight > 1 + 1e-9) throw new Error('Locked weights leave insufficient influence.')
  const remainder = Math.max(0, 1 - fixedTotal - weight)
  const available = 4 - fixed.length - Number(weight > 0)
  if (available < 0 || available === 0 && remainder > 1e-9) throw new Error('Locked bones use all available influence slots.')
  let free = weights.filter(item => item.boneId !== boneId && !locked.has(item.boneId))
    .sort((a, b) => b.weight - a.weight || compareNativeBoneId(a.boneId, b.boneId)).slice(0, available)
  if (remainder > 1e-9 && !free.length) {
    const fallback = bones.find(bone => bone.deform && bone.id !== boneId && !locked.has(bone.id))
    if (!fallback) throw new Error('No other unlocked deform bone can receive the remaining weight.')
    free = [{ boneId: fallback.id, weight: 1 }]
  }
  return [...(weight > 0 ? [{ boneId, weight }] : []), ...fixed, ...scaleSkinInfluences(free, remainder)]
}
