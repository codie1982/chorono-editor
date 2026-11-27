import { Euler, MathUtils, Mesh, Quaternion, Vector3, type Object3D } from 'three'
import type { ModelVector } from '../content/types'
import type { ModelIkPreview, ModelRigPreview } from '../rig/modelRigPreview'

export interface ModelRigGuidePoints { target: Vector3; pole?: Vector3 }

/** Apply view-only overrides on pose-owned nodes after native/keyed sampling.
 * No source, bone bind matrices, morph geometry or animation keys are edited. */
export function applyModelRigPreview(modelRoot: Object3D, nodeFor: (id: string) => Object3D | undefined, preview: ModelRigPreview): ModelRigGuidePoints | undefined {
  for (const [id, rotation] of Object.entries(preview.rotations)) {
    const bone = nodeFor(id)
    if (bone?.type === 'Bone') bone.quaternion.multiply(new Quaternion().setFromEuler(new Euler(
      MathUtils.degToRad(rotation.x), MathUtils.degToRad(rotation.y), MathUtils.degToRad(rotation.z), 'XYZ',
    )))
  }
  for (const [id, weights] of Object.entries(preview.morphWeights)) {
    const mesh = nodeFor(id)
    if (!(mesh instanceof Mesh) || !mesh.morphTargetInfluences) continue
    for (const [index, value] of Object.entries(weights)) if (mesh.morphTargetInfluences[Number(index)] !== undefined)
      mesh.morphTargetInfluences[Number(index)] = MathUtils.clamp(value, 0, 1)
  }
  if (preview.ik) return previewModelIk(modelRoot, nodeFor(preview.ik.tipId), preview.ik)
}

/** Preview IK over consecutive imported bones. The two-link analytic solve
 * preserves segment lengths and clamps unreachable goals to the reach interval.
 * The pole supplies the bend plane. Degenerate and non-uniformly scaled links
 * keep their sampled pose. Influence blends the solved local rotations. */
function previewModelIk(frame: Object3D, tip: Object3D | undefined, settings: ModelIkPreview): ModelRigGuidePoints | undefined {
  const middle = tip?.parent, root = settings.chainLength === 2 ? middle?.parent : middle
  if (tip?.type !== 'Bone' || middle?.type !== 'Bone' || root?.type !== 'Bone') return undefined
  const point = (node: Object3D) => node.getWorldPosition(new Vector3())
  const offset = (at: Vector3, v: ModelVector) => frame.localToWorld(frame.worldToLocal(at.clone()).add(new Vector3(v.x, v.y, v.z)))
  const tipPosition = point(tip), origin = point(root)
  const target = offset(tipPosition, settings.targetOffset)
  const pole = middle === root ? undefined : offset(origin, settings.poleOffset)
  const guides = { target, pole }
  const weight = MathUtils.clamp(settings.influence, 0, 1)
  if (!weight || !uniformWorldScale(root) || !uniformWorldScale(middle)) return guides
  if (!pole) {
    const before = root.quaternion.clone()
    aimJoint(root, tipPosition, target)
    root.quaternion.slerp(before, 1 - weight)
    return guides
  }
  const midPosition = point(middle)
  const a = midPosition.distanceTo(origin), b = tipPosition.distanceTo(midPosition), epsilon = Math.max(a, b) * 1e-6
  if (a < 1e-8 || b < 1e-8) return guides
  const direction = target.clone().sub(origin)
  const distance = direction.length()
  if (distance <= epsilon) direction.copy(midPosition).sub(origin)
  direction.normalize()
  const d = MathUtils.clamp(distance, Math.abs(a - b) + epsilon, a + b)
  const along = (a * a - b * b + d * d) / (2 * d)
  const projected = (p: Vector3) => p.addScaledVector(direction, -p.dot(direction))
  let bend = projected(pole.clone().sub(origin))
  if (bend.lengthSq() < epsilon * epsilon) bend = projected(midPosition.clone().sub(origin))
  if (bend.lengthSq() < epsilon * epsilon) bend = projected(Math.abs(direction.y) < .9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0))
  const elbow = origin.clone().addScaledVector(direction, along).addScaledVector(bend.normalize(), Math.sqrt(Math.max(0, a * a - along * along)))
  const goal = origin.clone().addScaledVector(direction, d)
  const beforeRoot = root.quaternion.clone(), beforeMiddle = middle.quaternion.clone()
  aimJoint(root, midPosition, elbow)
  aimJoint(middle, point(tip), goal)
  root.quaternion.slerp(beforeRoot, 1 - weight)
  middle.quaternion.slerp(beforeMiddle, 1 - weight)
  return guides
}

/** Rotate the child direction toward a world-space point in the parent's local frame. */
function aimJoint(joint: Object3D, from: Vector3, to: Vector3): void {
  const parent = joint.parent
  if (!parent) return
  const start = parent.worldToLocal(from.clone()).sub(joint.position)
  const end = parent.worldToLocal(to.clone()).sub(joint.position)
  if (start.lengthSq() > 1e-16 && end.lengthSq() > 1e-16)
    joint.quaternion.premultiply(new Quaternion().setFromUnitVectors(start.normalize(), end.normalize()))
}

/** The analytic preview assumes segment lengths remain invariant under rotation. */
function uniformWorldScale(node: Object3D): boolean {
  const { x, y, z } = node.getWorldScale(new Vector3())
  const largest = Math.max(x, y, z)
  return largest > 0 && largest - Math.min(x, y, z) <= largest * 1e-4
}
