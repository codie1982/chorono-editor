import { Euler, MathUtils, Mesh, Quaternion, type Object3D } from 'three'
import { FACE_MORPH_CHANNELS, type FaceRotation, type ModelFaceSettings } from './modelFaceSource'

/** Apply one authored or temporary face mapping to a reset, sampled pose.
 * Joint offsets compose locally. Look applies horizontal then vertical.
 * Morph weights are absolute and Three applies them in mesh-local space
 * before skinning. Only cloned bones and pose-owned weight arrays change. */
export function applyModelFace(face: ModelFaceSettings, nodeFor: (id: string) => Object3D | undefined): void {
  const { jaw, eyes, values } = face
  const rotation = new Euler(), offset = new Quaternion()
  const rotate = (id: string, axis: FaceRotation, weight: number) => {
    const bone = nodeFor(id)
    if (bone?.type !== 'Bone' || !weight) return
    rotation.set(0, 0, 0)
    rotation[axis.axis] = MathUtils.degToRad(axis.degrees * weight)
    bone.quaternion.multiply(offset.setFromEuler(rotation))
  }
  if (jaw) rotate(jaw.nodeId, jaw, values.jawOpen)
  if (eyes) for (const id of [eyes.leftId, eyes.rightId]) {
    if (!id) continue
    rotate(id, eyes.horizontal, values.eyeLookX)
    rotate(id, eyes.vertical, values.eyeLookY)
  }
  for (const channel of FACE_MORPH_CHANNELS) {
    const target = face.morphs[channel]
    if (!target) continue
    const mesh = nodeFor(target.nodeId)
    if (mesh instanceof Mesh && mesh.morphTargetInfluences?.[target.index] !== undefined)
      mesh.morphTargetInfluences[target.index] = values[channel]
  }
}
