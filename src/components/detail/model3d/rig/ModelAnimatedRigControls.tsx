'use client'

import { faceChannelRange } from '@/lib/model3d/face/modelFaceSource'
import { boundModelFaceChannels, modelFaceValuePath, writeModelCharacterValue } from '@/lib/model3d/animation/modelCharacterPath'
import { FACE_LABELS } from '@/lib/model3d/animation/modelTrackPresentation'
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
  if (!roles.length && !ik) return null
  const write = (path: string, value: number) => model.updateLayer(writeModelCharacterValue(model.previewLayer, path, value))
  const root = `model3d.content.instances.${instanceId}.rig.ik`
  return <details open className="min-w-0 space-y-2 border-t border-slate-700 pt-2 text-xs">
    <summary className="cursor-pointer font-semibold">Pose and IK animation</summary>
    {roles.map(role => {
      const path = modelFaceValuePath(instanceId, role)
      const [min, max] = faceChannelRange(role)
      return <ModelNumber key={role} label={FACE_LABELS[role]} keyPath={path} value={instance.face!.values[role]}
        min={min} max={max} step={.01} onChange={value => write(path, value)} />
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
