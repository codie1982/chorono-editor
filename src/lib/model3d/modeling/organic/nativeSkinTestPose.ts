import type { Model3DData } from '../../types'
import { nativeSkinRecord } from './nativeRigState'
import { withNativeSkin } from './nativeSkinCommands'

export interface NativeSkinTestPose {
  readonly boneId: string
  readonly axis: 'x' | 'y' | 'z'
  readonly angle: number
}

/** Sample a Skin-only FK test over the current model frame. The angle is an
 * additive local Euler offset in degrees. Reuse the existing Skin evaluation
 * without changing the frame, its weight rows, bind, source pose or keyframes.
 * A missing row or selected bone leaves the frame at its original pose. */
export function previewNativeSkinTestPose(data: Model3DData, objectId: string, test: NativeSkinTestPose): Model3DData {
  if (!Number.isFinite(test.angle) || Math.abs(test.angle) > 180) throw new Error('Bend angle must be from −180° to 180°.')
  const object = data.modeling?.objects.find(object => object.id === objectId)
  const source = nativeSkinRecord(object)?.settings.source
  if (!source?.bones.some(bone => bone.id === test.boneId) || !test.angle) return data
  return withNativeSkin(data, objectId, {
    ...source,
    bones: source.bones.map(bone => bone.id === test.boneId ? {
      ...bone,
      poseDelta: {
        ...bone.poseDelta,
        rotation: { ...bone.poseDelta.rotation, [test.axis]: bone.poseDelta.rotation[test.axis] + test.angle },
      },
    } : bone),
  })
}
