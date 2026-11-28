import { modelFaceJointIds, type ModelFaceSettings } from '../face/modelFaceSource'
import { Euler, MathUtils, Mesh, Quaternion, type Object3D } from 'three'
import type { ModelRigPreview } from '../rig/modelRigPreview'
import type { ModelIkSettings } from '../rig/modelRigSource'
import { applyModelIk, type ModelRigGuidePoints } from './applyModelIk'

/** Apply view-only overrides on pose-owned nodes after native/keyed sampling.
 * No source, bone bind matrices, morph geometry or animation keys are edited. */
export function applyModelRigPreview(modelRoot: Object3D, nodeFor: (id: string) => Object3D | undefined, preview: ModelRigPreview, saved?: ModelIkSettings, face?: ModelFaceSettings): ModelRigGuidePoints | undefined {
  const faceJoints = new Set(modelFaceJointIds(face))
  const faceMorphs = Object.values(face?.morphs ?? {})
  for (const [id, rotation] of Object.entries(preview.rotations)) {
    if (faceJoints.has(id)) continue
    const bone = nodeFor(id)
    if (bone?.type === 'Bone') bone.quaternion.multiply(new Quaternion().setFromEuler(new Euler(
      MathUtils.degToRad(rotation.x), MathUtils.degToRad(rotation.y), MathUtils.degToRad(rotation.z), 'XYZ',
    )))
  }
  for (const [id, weights] of Object.entries(preview.morphWeights)) {
    const mesh = nodeFor(id)
    if (!(mesh instanceof Mesh) || !mesh.morphTargetInfluences) continue
    for (const [index, value] of Object.entries(weights)) {
      const morphIndex = Number(index)
      if (mesh.morphTargetInfluences[morphIndex] !== undefined && !faceMorphs.some(target =>
        target?.nodeId === id && target.index === morphIndex))
        mesh.morphTargetInfluences[morphIndex] = MathUtils.clamp(value, 0, 1)
    }
  }
  if (preview.ik) {
    const tip = nodeFor(preview.ik.tipId), middle = tip?.parent
    const root = preview.ik.chainLength === 2 ? middle?.parent : middle
    const ownsJoint = (node?: Object3D | null) => node && faceJoints.has(node.userData.choronoNode)
    if (!ownsJoint(root) && !ownsJoint(middle)) return applyModelIk(modelRoot, tip, preview.ik)
  }
  if (saved) return applyModelIk(modelRoot, nodeFor(saved.tipId), saved)
}
