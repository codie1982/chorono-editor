import type { SkinInfluence } from '../../../animation/skin/skinInfluences'
export type { SkinInfluence } from '../../../animation/skin/skinInfluences'
import { Matrix4, Vector3 } from 'three'
import { dependencyOrder } from '../../../core/graph/dependencyOrder'
import type { ModelVector } from '../../content/types'
import { canonicalJson, hashCanonicalRecords } from '../../../hash/CanonicalRecordHash'
import { modelPlacementMatrix } from '../object-tools/modelPlacementMatrix'
export interface BoneTransform { readonly position: ModelVector; readonly rotation: ModelVector }
export interface NativeBone { readonly id: string; readonly name: string; readonly parentId: string | null; readonly restLocal: BoneTransform; readonly poseDelta: BoneTransform; readonly displayLength: number; readonly deform: boolean }
export interface CorrectiveMorph { readonly id: string; readonly name: string; readonly space: 'bind'; readonly weight: number; readonly deltas: Readonly<Record<string, ModelVector>>;
  readonly driver?: { readonly boneId: string; readonly axis: 'x' | 'y' | 'z'; readonly from: number; readonly to: number } }
/** Q1-O object-owned static organic trial. Bone and vertex IDs are scoped to
 * the owning native object; copies detach the full source. Bind matrices are
 * separate, column-major mesh-local→joint-bind values, never recomputed on read.
 * Runtime matrices/normal buffers stay outside JSON. Missing vertex weights
 * explicitly mean unchanged rest/input position, not hidden root assignment. */
export interface NativeSkinSource {
  readonly version: 1; readonly bones: readonly NativeBone[]
  readonly bind: { readonly inputFingerprint: string; readonly restFingerprint: string; readonly inverseBind: Readonly<Record<string, readonly number[]>> }
  readonly lockedBoneIds?: readonly string[]
  /** A bone ID also identifies its single FK helper within this Skin. */
  readonly fkHelperBoneIds?: readonly string[]
  readonly weights: Readonly<Record<string, readonly SkinInfluence[]>>; readonly morphs: readonly CorrectiveMorph[]
}
/** Return a detached rigid identity delta in local metres/XYZ degrees. */
export const zeroBoneTransform = (): BoneTransform => ({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } })
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const only = (v: object, keys: readonly string[]) => Object.keys(v).every(k => keys.includes(k))
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z][\w-]{0,63}$/.test(v)
const vector = (p: unknown): p is ModelVector => object(p) && Object.keys(p).sort().join(',') === 'x,y,z' && Object.values(p).every(v => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e4)
const transform = (t: unknown): t is BoneTransform => object(t) && only(t, ['position', 'rotation']) && vector(t.position) && vector(t.rotation)
/** Codepoint order keeps fingerprints and equal-weight ties locale-independent. */
export const compareNativeBoneId = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0

/** Rest change detector is independent of bone storage order, names, pose and
 * display size. Hierarchy/rest matrices change binding; rename/reorder do not. */
export function nativeRestFingerprint(bones: readonly NativeBone[]): string {
  return hashCanonicalRecords('native-skin-rest-v1', [...bones].sort((a, b) => compareNativeBoneId(a.id, b.id)).map(b => canonicalJson({ id: b.id, parentId: b.parentId, restLocal: b.restLocal })))
}
/** Parent-first rigid FK: J=Jparent·Rest·Delta (XYZ degrees/local metres).
 * Uses the native placement TRS helper with scale1; no2D affine casts. Input
 * must pass source admission. Cycles/missing parents reject; map/Mat4 are owned. */
export function nativeBoneMatrices(bones: readonly NativeBone[], pose = true): ReadonlyMap<string, Matrix4> {
  const byId = new Map(bones.map(bone => [bone.id, bone]))
  const edges: Array<readonly [string, string]> = []
  for (const bone of bones) {
    if (!bone.parentId) continue
    if (!byId.has(bone.parentId)) throw new Error('Native skeleton has a missing parent.')
    edges.push([bone.parentId, bone.id])
  }
  const order = dependencyOrder(byId.keys(), edges)
  if (order.blocked.size) throw new Error('Native skeleton has a parent cycle.')
  const result = new Map<string, Matrix4>()
  const matrix = (transform: BoneTransform) => modelPlacementMatrix({ ...transform, scale: 1 })
  for (const id of order.order) {
    const bone = byId.get(id)!
    const value = bone.parentId ? result.get(bone.parentId)!.clone() : new Matrix4()
    value.multiply(matrix(bone.restLocal))
    if (pose) value.multiply(matrix(bone.poseDelta))
    result.set(id, value)
  }
  return result
}
/** Admit a bounded hierarchy for both unbound skeletons and legacy Skin. */
export function assertNativeBones(value: unknown): asserts value is readonly NativeBone[] {
  if (!Array.isArray(value) || !value.length || value.length > 32) throw new Error('A native skeleton requires 1–32 bones.')
  const ids = new Set<string>()
  for (const b of value) {
    if (!object(b) || !id(b.id) || ids.has(b.id) || !only(b, ['id', 'name', 'parentId', 'restLocal', 'poseDelta', 'displayLength', 'deform'])
      || typeof b.name !== 'string' || !b.name.trim() || b.name.length > 100 || b.parentId !== null && !id(b.parentId) || !transform(b.restLocal) || !transform(b.poseDelta)
      || typeof b.displayLength !== 'number' || !Number.isFinite(b.displayLength) || b.displayLength < 1e-6 || b.displayLength > 1000 || typeof b.deform !== 'boolean') throw new Error('Invalid native bone transform/identity.')
    ids.add(b.id)
  }
  nativeBoneMatrices(value)
}

/** Strict finite portable admission, including disabled rows. First trial:
 * ≤32 rigid bones,≤4 normalized influences/vertex,≤8 bind-space targets and
 * ≤8192 total sparse deltas. Pose drivers use explicit local Euler delta angle.
 * Source topology/vertex ownership and stale rest are checked on evaluation. */
export function assertNativeSkinSource(value: unknown): asserts value is NativeSkinSource {
  const s = value as NativeSkinSource
  if (!object(s) || s.version !== 1 || !only(s, ['version', 'bones', 'bind', 'weights', 'morphs', 'lockedBoneIds', 'fkHelperBoneIds'])) throw new Error('Invalid native Skin source.')
  assertNativeBones(s.bones)
  const ids = new Set(s.bones.map(bone => bone.id))
  if (s.fkHelperBoneIds !== undefined && (!Array.isArray(s.fkHelperBoneIds) || new Set(s.fkHelperBoneIds).size !== s.fkHelperBoneIds.length
    || s.fkHelperBoneIds.some(id => !ids.has(id)))) throw new Error('Invalid native FK helper bone.')
  if (!object(s.bind) || !only(s.bind, ['inputFingerprint', 'restFingerprint', 'inverseBind']) || typeof s.bind.inputFingerprint !== 'string' || s.bind.inputFingerprint.length > 2e6
    || typeof s.bind.restFingerprint !== 'string' || s.bind.restFingerprint.length !== 16 || !object(s.bind.inverseBind) || Object.keys(s.bind.inverseBind).length !== ids.size) throw new Error('Invalid native Skin binding.')
  for (const bone of s.bones) {
    const values = s.bind.inverseBind[bone.id]
    if (!Object.hasOwn(s.bind.inverseBind, bone.id) || !Array.isArray(values) || values.length !== 16 || values.some(v => !Number.isFinite(v) || Math.abs(v) > 1e5)) throw new Error('Invalid native inverse bind matrix.')
    const m = new Matrix4().fromArray(values), a = new Vector3().setFromMatrixColumn(m, 0), b = new Vector3().setFromMatrixColumn(m, 1), c = new Vector3().setFromMatrixColumn(m, 2)
    if ([Math.abs(a.lengthSq() - 1), Math.abs(b.lengthSq() - 1), Math.abs(c.lengthSq() - 1), Math.abs(a.dot(b)), Math.abs(a.dot(c)), Math.abs(b.dot(c)), Math.abs(m.determinant() - 1), Math.abs(values[3]), Math.abs(values[7]), Math.abs(values[11]), Math.abs(values[15] - 1)].some(v => v > 1e-6)) throw new Error('Native Skin trial supports rigid inverse bind matrices only.')
  }
  if (!object(s.weights) || Object.keys(s.weights).length > 8192) throw new Error('Invalid native weight source/budget.')
  const deform = new Set(s.bones.filter(b => b.deform).map(b => b.id))
  if (s.lockedBoneIds !== undefined && (!Array.isArray(s.lockedBoneIds) || new Set(s.lockedBoneIds).size !== s.lockedBoneIds.length
    || s.lockedBoneIds.some(id => !deform.has(id)))) throw new Error('Invalid locked native Skin bone.')
  for (const weights of Object.values(s.weights)) {
    if (!Array.isArray(weights) || !weights.length || weights.length > 4 || new Set(weights.map(w => w.boneId)).size !== weights.length
      || weights.some(w => !object(w) || !only(w, ['boneId', 'weight']) || typeof w.boneId !== 'string' || !deform.has(w.boneId)
        || typeof w.weight !== 'number' || !Number.isFinite(w.weight) || w.weight <= 0 || w.weight > 1)
      || Math.abs(weights.reduce((sum, w) => sum + w.weight, 0) - 1) > 1e-8) throw new Error('Skin weights must be positive, normalized and address at most4 deform bones.')
  }
  if (!Array.isArray(s.morphs) || s.morphs.length > 8) throw new Error('Invalid corrective morph budget.')
  const morphIds = new Set<string>(); let deltas = 0
  for (const m of s.morphs) {
    if (!object(m) || !id(m.id) || morphIds.has(m.id) || !only(m, ['id', 'name', 'space', 'weight', 'deltas', 'driver']) || typeof m.name !== 'string' || !m.name.trim() || m.name.length > 100
      || m.space !== 'bind' || typeof m.weight !== 'number' || !Number.isFinite(m.weight) || m.weight < 0 || m.weight > 1 || !object(m.deltas) || Object.values(m.deltas).some(p => !vector(p))) throw new Error('Invalid bind-space corrective target.')
    morphIds.add(m.id); deltas += Object.keys(m.deltas).length
    if (deltas > 8192) throw new Error('Corrective sparse delta budget exceeded.')
    const d = m.driver
    if (d && (!object(d) || !only(d, ['boneId', 'axis', 'from', 'to']) || typeof d.boneId !== 'string' || !ids.has(d.boneId) || typeof d.axis !== 'string' || !['x', 'y', 'z'].includes(d.axis) || typeof d.from !== 'number' || typeof d.to !== 'number' || !Number.isFinite(d.from) || !Number.isFinite(d.to) || Math.max(Math.abs(d.from), Math.abs(d.to)) > 3600 || d.to - d.from < 1e-6)) throw new Error('Invalid corrective local-angle driver.')
  }
}
