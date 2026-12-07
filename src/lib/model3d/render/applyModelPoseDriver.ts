import { Quaternion, Vector3, type Object3D } from 'three'
import { modelPoseDriverAngle, sampleModelPoseDriver, type ModelPoseDriver } from '../rig/modelPoseDriver'

/** Readout for the current evaluated pose. Angle is unsigned in degrees,
 * position is the normalized input after applying the hold mix. */
export interface ModelPoseDriverMeasurement { readonly angleDegrees: number; readonly position: number }

/** Measure the post-IK segment against a reference node's local direction,
 * comparing them in world space. A degenerate direction has no readout and
 * leaves the sampled base pose intact. Driver samples are local offsets on
 * pose-owned bones. A teaching preview may temporarily own selected targets.
 * This synchronous adapter borrows the nodes and never mutates source data. */
export function applyModelPoseDriver(
  driver: ModelPoseDriver,
  nodeFor: (id: string) => Object3D | undefined,
  testRotations?: Readonly<Record<string, unknown>>,
  testFaceJoints?: readonly string[],
): ModelPoseDriverMeasurement | undefined {
  const { rootId, middleId, referenceId, referenceDirection } = driver.measurement
  const root = nodeFor(rootId), middle = nodeFor(middleId), reference = nodeFor(referenceId)
  if (!root || !middle || !reference) return undefined

  const direction = middle.getWorldPosition(new Vector3()).sub(root.getWorldPosition(new Vector3()))
  reference.updateWorldMatrix(true, false)
  const axis = new Vector3(referenceDirection.x, referenceDirection.y, referenceDirection.z)
    .transformDirection(reference.matrixWorld)
  const angleDegrees = modelPoseDriverAngle(direction, axis)
  if (angleDegrees === undefined) return undefined

  const { position, joints } = sampleModelPoseDriver(driver, angleDegrees)
  const localOffset = new Quaternion()
  for (const [id, offset] of Object.entries(joints)) {
    if ((testRotations && Object.hasOwn(testRotations, id)) || testFaceJoints?.includes(id)) continue
    const bone = nodeFor(id)
    if (bone?.type === 'Bone') bone.quaternion.multiply(localOffset.set(offset.x, offset.y, offset.z, offset.w).normalize())
  }
  return { angleDegrees, position }
}
