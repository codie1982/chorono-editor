import { Euler, MathUtils, Mesh, Quaternion, type Object3D } from 'three'
import type { ModelRigPreview } from '../rig/modelRigPreview'
import type { ModelIkSettings } from '../rig/modelRigSource'
import { applyModelIk, type ModelRigGuidePoints } from './applyModelIk'

/** Apply view-only overrides on pose-owned nodes after native/keyed sampling.
 * No source, bone bind matrices, morph geometry or animation keys are edited. */
export function applyModelRigPreview(modelRoot: Object3D, nodeFor: (id: string) => Object3D | undefined, preview: ModelRigPreview, saved?: ModelIkSettings): ModelRigGuidePoints | undefined {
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
  const ik = preview.ik ?? saved
  if (ik) return applyModelIk(modelRoot, nodeFor(ik.tipId), ik)
}
