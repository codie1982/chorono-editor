'use client'

import { faceChannelRange } from '@/lib/model3d/face/modelFaceSource'
import { MODEL_POSE_DRIVER_CONTROLS, boundModelFaceChannels, modelFaceValuePath, modelPoseDriverControlPath, writeModelCharacterValue } from '@/lib/model3d/animation/modelCharacterPath'
import { faceLabel } from '@/lib/model3d/animation/modelTrackPresentation'
import type { ModelContentInstance } from '@/lib/model3d/content/types'
import type { ModelClipEditor } from '../../ModelContentTimeline'
import { ModelNumber } from '../ModelNumber'

/** Animate scalar controls from an existing saved setup. Stable role paths
 * share the same key authoring as Inspector transforms. */
export function ModelAnimatedRigControls({ instance, instanceId, model }: {
  instance: ModelContentInstance; instanceId: string; model: ModelClipEditor
}) {
  const roles = boundModelFaceChannels(instance.face)
  const ik = instance.rig?.ik
  const driver = instance.poseDriver
  if (!roles.length && !ik && !driver) return null
  const write = (path: string, value: number) => model.updateLayer(writeModelCharacterValue(model.previewLayer, path, value))
  const root = `model3d.content.instances.${instanceId}.rig.ik`
  return <details open className="min-w-0 space-y-2 border-t border-slate-700 pt-2 text-xs">
    <summary className="cursor-pointer font-semibold">Pose and IK animation</summary>
    {roles.map(role => {
      const path = modelFaceValuePath(instanceId, role)
      const [min, max] = faceChannelRange(role)
      return <ModelNumber key={role} label={faceLabel(instance.face,role)} keyPath={path} value={instance.face!.values[role]}
        min={min} max={max} step={.01} resetValue={0} onChange={value => write(path, value)} />
    })}
    {driver && MODEL_POSE_DRIVER_CONTROLS.map(control => {
      const path = modelPoseDriverControlPath(instanceId, control)
      return <ModelNumber key={control} label={control === 'hold' ? 'Hold weight' : 'Held pose position'}
        keyPath={path} value={driver[control]} min={0} max={1} step={.01} onChange={value => write(path, value)} />
    })}
    {ik && <>
      <ModelNumber label="IK influence" keyPath={`${root}.influence`} value={ik.influence} min={0} max={1} step={.01}
        onChange={value => write(`${root}.influence`, value)} />
      {(['targetOffset', 'poleOffset'] as const).flatMap(field => (['x', 'y', 'z'] as const).map(axis => {
        const path = `${root}.${field}.${axis}`
        return <ModelNumber key={path} label={`IK ${field === 'targetOffset' ? 'target' : 'pole'} ${axis.toUpperCase()}`}
          keyPath={path} value={ik[field][axis]} min={-10} max={10} step={.01} onChange={value => write(path, value)} />
      }))}
    </>}
  </details>
}
