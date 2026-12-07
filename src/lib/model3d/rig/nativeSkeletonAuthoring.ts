import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { ModelVector } from '../content/types'
import { modelPlacementMatrix } from '../modeling/object-tools/modelPlacementMatrix'
import { assertNativeBones, nativeBoneMatrices, zeroBoneTransform, type BoneTransform, type NativeBone } from '../modeling/organic/nativeSkinSource'

interface NativeSkeletonSegment {
  readonly boneId: string
  readonly parentId: string | null
  readonly connectedToParent: boolean
  readonly head: ModelVector
  readonly tail: ModelVector
}

type Segment = { head: Vector3; tail: Vector3 }
const minimumLength = 1e-6
const jointToleranceSquared = 1e-16
const up = new Vector3(0, 1, 0)

/** Read the displayed bone endpoints in metres in the skeleton placement
 * space. Parent-first order comes from the same FK used for deformation.
 * Returned points are detached and can be projected without a Skin binding. */
export function nativeSkeletonSegments(bones: readonly NativeBone[], pose = false): NativeSkeletonSegment[] {
  const byId = new Map(bones.map(bone => [bone.id, bone]))
  const frames = nativeBoneMatrices(bones, pose)
  return Array.from(frames, ([boneId, frame]) => {
    const bone = byId.get(boneId)!
    const { head, tail } = segment(frame, bone.displayLength)
    const parent = bone.parentId ? byId.get(bone.parentId) : undefined
    const connectedToParent = !!parent && sameJoint(head, segment(frames.get(parent.id)!, parent.displayLength).tail)
    return { boneId, parentId: bone.parentId, connectedToParent, head: plainPoint(head), tail: plainPoint(tail) }
  })
}

/** Collect the selected bone and all descendants, regardless of storage order.
 * Missing IDs produce an empty set. The source hierarchy must be admitted. */
export function nativeBoneBranch(bones: readonly NativeBone[], boneId: string): ReadonlySet<string> {
  const descendants = new Map<string, string[]>()
  const queue: string[] = []
  for (const bone of bones) {
    if (bone.id === boneId) queue.push(boneId)
    if (!bone.parentId) continue
    const children = descendants.get(bone.parentId)
    if (children) children.push(bone.id)
    else descendants.set(bone.parentId, [bone.id])
  }
  for (let index = 0; index < queue.length; index++) queue.push(...descendants.get(queue[index]) ?? [])
  return new Set(queue)
}

/** Capture a converter from mesh-local joint head to a bone's local pose
 * translation. FK factors the head as parent pose · rest local · pose delta.
 * Reuse the inverse parent-and-rest frame for all samples of a single drag. */
export function nativeBonePoseTranslation(bones: readonly NativeBone[], boneId: string): ((head: ModelVector) => ModelVector) | undefined {
  const bone = bones.find(entry => entry.id === boneId)
  if (!bone) return
  const frames = nativeBoneMatrices(bones)
  const delta = modelPlacementMatrix({ ...bone.poseDelta, scale: 1 })
  const toPose = delta.multiply(frames.get(boneId)!.clone().invert())
  return head => {
    const local = point(head).applyMatrix4(toPose)
    return plainPoint(point(local))
  }
}

/** Append one bone for each new endpoint. A new chain starts with two picked
 * points. A branch starts at the selected parent's existing tail and takes
 * only the new endpoints. Coordinates are in the shared placement's metres.
 * Existing bones and identities are retained. Invalid points, degenerate
 * segments and over-budget chains are rejected as a whole. */
export function extendNativeSkeleton(
  bones: readonly NativeBone[], points: readonly ModelVector[], parentBoneId?: string,
): NativeBone[] {
  if (bones.length) assertNativeBones(bones)
  const parent = bones.find(bone => bone.id === parentBoneId)
  if (parentBoneId !== undefined && !parent) throw new Error('Choose an existing parent bone.')
  if (points.length < (parent ? 1 : 2)) throw new Error('Place at least two distinct points to draw a bone.')
  if (bones.length + points.length - Number(!parent) > 32) throw new Error('A native skeleton supports at most 32 bones.')
  const frames = nativeBoneMatrices(bones, false)
  let parentFrame = parent ? frames.get(parent.id)! : new Matrix4()
  let head = parent ? segment(parentFrame, parent.displayLength).tail : point(points[0])
  let parentId = parent?.id ?? null
  const next = [...bones]
  const ids = new Set(next.map(bone => bone.id))
  let ordinal = 1
  for (const endpoint of points.slice(parent ? 0 : 1)) {
    const tail = point(endpoint)
    const { frame, length } = aimFrame(head, tail, parentFrame)
    while (ids.has(`bone_${ordinal}`)) ordinal += 1
    const id = `bone_${ordinal}`
    next.push({ id, name: `Bone ${ordinal}`, parentId, restLocal: rigidBoneTransform(parentFrame.clone().invert().multiply(frame)),
      poseDelta: zeroBoneTransform(), displayLength: length, deform: true })
    ids.add(id)
    parentId = id
    parentFrame = frame
    head = tail
  }
  assertNativeBones(next)
  return next
}

/** Move one rest endpoint in placement metres. Coincident parent-tail and
 * child-head endpoints are treated as one joint within 1e-8 m. Adjacent ends
 * stay fixed unless a branch move also translates the selected descendants.
 * Existing pose deltas and identities survive; an invalid resulting segment
 * aborts the edit so the caller can keep its current preview. */
export function moveNativeSkeletonJoint(
  bones: readonly NativeBone[], boneId: string, part: 'head' | 'tail', position: ModelVector, moveBranch = false,
): NativeBone[] {
  assertNativeBones(bones)
  const byId = new Map(bones.map(bone => [bone.id, bone]))
  const active = byId.get(boneId)
  if (!active) throw new Error('Choose an existing bone joint.')
  const frames = nativeBoneMatrices(bones, false)
  const endpoints = new Map(Array.from(frames, ([id, frame]) => [id, segment(frame, byId.get(id)!.displayLength)]))
  const current = endpoints.get(boneId)![part]
  const destination = point(position)
  if (sameJoint(destination, current)) return [...bones]
  const delta = destination.clone().sub(current)
  const parentTail = active.parentId ? endpoints.get(active.parentId)!.tail : undefined
  const sharedTail = part === 'tail' ? boneId : parentTail && sameJoint(parentTail, current) ? active.parentId : undefined
  const branch = new Set<string>()
  const nextFrames = new Map<string, Matrix4>()
  const edits = new Map<string, NativeBone>()

  for (const [id, previousFrame] of Array.from(frames)) {
    const bone = byId.get(id)!
    const previous = endpoints.get(id)!
    const branchRoot = id === boneId && part === 'head'
    const inBranch = moveBranch && (branchRoot || !!bone.parentId && (bone.parentId === boneId || branch.has(bone.parentId)))
    if (inBranch) branch.add(id)
    const attachedHead = !!sharedTail && bone.parentId === sharedTail && sameJoint(previous.head, current)
    const head = inBranch ? previous.head.clone().add(delta) : attachedHead || branchRoot ? destination : previous.head
    const tail = inBranch ? previous.tail.clone().add(delta) : id === sharedTail ? destination : previous.tail
    const parentFrame = bone.parentId ? nextFrames.get(bone.parentId)! : undefined
    const ownFrameChanged = head !== previous.head || tail !== previous.tail
    const aimed = ownFrameChanged ? aimFrame(head, tail, previousFrame) : undefined
    const frame = aimed?.frame ?? previousFrame
    nextFrames.set(id, frame)
    if (ownFrameChanged || (bone.parentId && parentFrame !== frames.get(bone.parentId))) {
      const localFrame = parentFrame ? parentFrame.clone().invert().multiply(frame) : frame
      edits.set(id, { ...bone, restLocal: rigidBoneTransform(localFrame), displayLength: aimed?.length ?? bone.displayLength })
    }
  }
  const result = bones.map(bone => edits.get(bone.id) ?? bone)
  assertNativeBones(result)
  return result
}

/** Read translation and XYZ Euler degrees from a TRS frame. Callers handle
 * any positive uniform scale separately before storing a rigid bone. */
export function rigidBoneTransform(frame: Matrix4): BoneTransform {
  const translation = new Vector3(), rotation = new Quaternion(), scale = new Vector3()
  frame.decompose(translation, rotation, scale)
  const angular = new Euler().setFromQuaternion(rotation, 'XYZ')
  return { position: plainPoint(translation),
    rotation: plainPoint({ x: MathUtils.radToDeg(angular.x), y: MathUtils.radToDeg(angular.y), z: MathUtils.radToDeg(angular.z) }) }
}

/** Use the existing frame's twist, swinging its longitudinal +Y axis to
 * the edited segment direction. A collapsed segment has no valid frame. */
function aimFrame(head: Vector3, tail: Vector3, reference: Matrix4) {
  const direction = tail.clone().sub(head)
  const length = direction.length()
  if (!Number.isFinite(length) || length < minimumLength) throw new Error('A bone requires distinct endpoints.')
  const rotation = new Quaternion().setFromRotationMatrix(reference)
  const swing = new Quaternion().setFromUnitVectors(up.clone().applyQuaternion(rotation), direction.divideScalar(length))
  const frame = new Matrix4().makeRotationFromQuaternion(swing.multiply(rotation)).setPosition(head)
  return { frame, length }
}

function segment(frame: Matrix4, length: number): Segment {
  return { head: new Vector3().setFromMatrixPosition(frame), tail: new Vector3(0, length, 0).applyMatrix4(frame) }
}

function sameJoint(a: Vector3, b: Vector3): boolean {
  return a.distanceToSquared(b) <= jointToleranceSquared
}

function point(value: ModelVector): Vector3 {
  if (![value.x, value.y, value.z].every(coordinate => Number.isFinite(coordinate) && Math.abs(coordinate) <= 1e4)) {
    throw new Error('Bone position is outside the supported range.')
  }
  return new Vector3(value.x, value.y, value.z)
}

function plainPoint({ x, y, z }: ModelVector): ModelVector {
  // Canonicalise negative zero, which the portable JSON encoder writes as zero.
  return { x: x === 0 ? 0 : x, y: y === 0 ? 0 : y, z: z === 0 ? 0 : z }
}
