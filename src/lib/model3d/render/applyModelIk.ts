import { MathUtils, Quaternion, Vector3, type Object3D } from 'three'
import type { Model3DData } from '../types'
import { modelPlacementMatrix } from '../modeling/object-tools/modelPlacementMatrix'
import { sampleFootContact } from '../rig/footContacts'
import type { ModelVector } from '../content/types'
import type { ModelIkSettings, ModelIkStatus } from '../rig/modelRigSource'
import { solveTwoBoneIk3D } from '../rig/solveTwoBoneIk3D'

/** World-space guides available for projection only. */
export interface ModelRigGuidePoints { target: Vector3; pole?: Vector3; status: ModelIkStatus }

/** Resolve an instance-local IK setting on a sampled Three hierarchy. Both
 * saved and test poses use this adapter and the same two-link solver. Only the
 * pose-owned local rotations change. Points and tolerance checks use world
 * coordinates; input offsets use normalized instance axes. */
export function applyModelIk(frame: Object3D, tip: Object3D | undefined, settings: ModelIkSettings, model?: Model3DData): ModelRigGuidePoints | undefined {
  const middle = tip?.parent, root = settings.chainLength === 2 ? middle?.parent : middle
  if (tip?.type !== 'Bone' || middle?.type !== 'Bone' || root?.type !== 'Bone') return undefined
  const tipPosition = worldPoint(tip), origin = worldPoint(root)
  const contact=settings.contacts && sampleFootContact(settings.contacts,model?.content?.timeMs??0)
  const target = offsetPoint(frame, tipPosition, settings.targetOffset)
  if(contact){
    target.set(contact.x,contact.y,contact.z)
    if(contact.propId){
      const prop=model?.modeling?.objects.find(item=>item.id===contact.propId)
      if(!prop)throw Error('Rebind the missing contact prop.')
      target.applyMatrix4(modelPlacementMatrix(prop))
    }
    frame.parent?.localToWorld(target)
  }
  const pole = middle === root ? undefined : offsetPoint(frame, origin, settings.poleOffset)
  const guides = { target, pole }
  const weight = MathUtils.clamp(settings.influence, 0, 1)*(settings.contacts?.length?contact?.weight??0:1)
  if (!weight) return { ...guides, status: 'disabled' }
  if (!root.parent || !uniformWorldFrame(root.parent) || !uniformWorldFrame(root) || !uniformWorldFrame(middle))
    return { ...guides, status: 'unsupported-transform' }
  const orientation = contact?.preserveOrientation ? tip.getWorldQuaternion(new Quaternion()).normalize() : undefined
  if (!pole) {
    if (origin.distanceTo(tipPosition) < 1e-8) return { ...guides, status: 'degenerate-chain' }
    const before = root.quaternion.clone()
    aimJoint(root, tipPosition, target)
    root.quaternion.slerp(before, 1 - weight)
  } else {
    const midPosition = worldPoint(middle)
    const solved = solveTwoBoneIk3D(origin, midPosition, tipPosition, target, pole)
    if (!solved) return { ...guides, status: 'degenerate-chain' }
    const beforeRoot = root.quaternion.clone(), beforeMiddle = middle.quaternion.clone()
    aimJoint(root, midPosition, solved.elbow)
    aimJoint(middle, worldPoint(tip), solved.goal)
    // An imported bone can be nearly uniform yet change its world link
    // length by a few micrometres after rotation. Re-measure both lengths
    // once before blending. Exact rigid chains need no correction.
    if (contact) {
      const bent=worldPoint(middle), end=worldPoint(tip)
      const residual=end.distanceTo(new Vector3(solved.goal.x,solved.goal.y,solved.goal.z))
      if (residual>Math.max(1e-8,(origin.distanceTo(bent)+bent.distanceTo(end))*1e-6)) {
        const correction=solveTwoBoneIk3D(origin,bent,end,target,pole)
        if (correction) {
          aimJoint(root,bent,correction.elbow)
          aimJoint(middle,worldPoint(tip),correction.goal)
        }
      }
    }
    root.quaternion.slerp(beforeRoot, 1 - weight)
    middle.quaternion.slerp(beforeMiddle, 1 - weight)
  }
  // Parent rotations already include influence and the release envelope.
  // Cancel only that rotation at the ankle. The tip position is unchanged.
  if (orientation)
    tip.quaternion.copy(middle.getWorldQuaternion(new Quaternion()).normalize().invert().multiply(orientation)).normalize()
  const actual = worldPoint(tip), elbow = worldPoint(middle)
  const tolerance = Math.max(1e-8, (origin.distanceTo(elbow) + elbow.distanceTo(actual)) * 1e-6)
  const reached = actual.distanceTo(target) <= tolerance
  const straight=!!contact && reached && Math.abs(origin.distanceTo(elbow)+elbow.distanceTo(actual)-origin.distanceTo(actual))<=tolerance
  return { ...guides, status: straight?'straight-knee':reached ? 'reached' : weight < 1 ? 'blended' : 'clamped' }
}

/** Read a detached world-space joint position and refresh ancestor matrices. */
function worldPoint(node: Object3D): Vector3 {
  return node.getWorldPosition(new Vector3())
}

/** Apply a normalized local offset while returning a world-space guide point. */
function offsetPoint(frame: Object3D, at: Vector3, offset: ModelVector): Vector3 {
  return frame.localToWorld(frame.worldToLocal(at.clone()).add(new Vector3(offset.x, offset.y, offset.z)))
}

/** Rotate the child direction toward a world point in the parent's local frame. */
function aimJoint(joint: Object3D, from: Vector3, to: ModelVector): void {
  const parent = joint.parent!
  const start = parent.worldToLocal(from.clone()).sub(joint.position)
  const end = parent.worldToLocal(new Vector3(to.x, to.y, to.z)).sub(joint.position)
  if (start.lengthSq() > 1e-16 && end.lengthSq() > 1e-16)
    joint.quaternion.premultiply(new Quaternion().setFromUnitVectors(start.normalize(), end.normalize()))
}

/** An orthogonal positive uniform basis preserves rigid link lengths. Reject
 * reflections and shear, which cannot be detected from axis lengths alone. */
function uniformWorldFrame(node: Object3D): boolean {
  const matrix = node.matrixWorld
  const x = new Vector3().setFromMatrixColumn(matrix, 0)
  const y = new Vector3().setFromMatrixColumn(matrix, 1)
  const z = new Vector3().setFromMatrixColumn(matrix, 2)
  const lengths = [x.length(), y.length(), z.length()], largest = Math.max(...lengths)
  if (!(largest > 0 && largest - Math.min(...lengths) <= largest * 1e-4 && matrix.determinant() > 0)) return false
  x.normalize(); y.normalize(); z.normalize()
  return Math.max(Math.abs(x.dot(y)), Math.abs(x.dot(z)), Math.abs(y.dot(z))) <= 1e-4
}
