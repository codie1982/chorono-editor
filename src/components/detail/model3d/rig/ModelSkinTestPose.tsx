'use client'

import type { NativeBone } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import { ModelNumber } from '../ModelNumber'
import type { NativeSkinTestPoseControls } from './useNativeSkinTestPose'

const control = 'min-h-9 rounded border border-[var(--desktop-line,#32445d)] px-2 text-xs hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300'

/** The bend belongs to the selected joint at start. The named joint remains
 * visible while the active weight influence changes in the parent panel. */
export function ModelSkinTestPose({ controls, boneId, bones }: {
  controls: NativeSkinTestPoseControls; boneId: string; bones: readonly NativeBone[]
}) {
  const { test, error } = controls
  return <section aria-label="Skin bend test" className="space-y-2 rounded border border-[var(--desktop-line,#32445d)] p-2">
    {!test ? <button type="button" className={control} onClick={() => controls.start(boneId)}>Bend active bone</button> : <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span role="status">Testing {bones.find(bone => bone.id === test.boneId)?.name ?? test.boneId}</span>
        <button type="button" className={control} onClick={controls.stop}>End bend test</button>
      </div>
      <label className="flex items-center justify-between gap-2">Bend axis
        <select className={control} value={test.axis} onChange={event => controls.update({ axis: event.target.value as typeof test.axis })}>
          <option value="x">Local X</option>
          <option value="y">Local Y</option>
          <option value="z">Local Z</option>
        </select>
      </label>
      <ModelNumber label="Test bend angle" unit="°" value={test.angle} min={-180} max={180} step={1} onChange={angle => controls.update({ angle })} />
      <input type="range" aria-label="Test bend angle slider" className="w-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300"
        min={-180} max={180} value={test.angle} onChange={event => controls.update({ angle: event.target.valueAsNumber })} />
      <p className="text-slate-300">Temporary pose. Weight editing stays active.</p>
    </>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
  </section>
}
