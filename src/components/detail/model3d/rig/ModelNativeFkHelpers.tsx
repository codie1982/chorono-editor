'use client'

import type { NativeSkinSource } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import { resolveNativeBone } from '@/lib/model3d/modeling/organic/nativeRigState'
import { assignNativeFkHelpers, nativeFkTargets, rotateNativeFkHelper } from '@/lib/model3d/modeling/organic/nativeFkHelpers'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'

/** Create/select real native FK bindings. Pose edits use the existing rig
 * preview transaction and saved bone delta. Adding/removing a binding is
 * a discrete history action and leaves the evaluated pose unchanged. */
export function ModelNativeFkHelpers({ source, boneId, onBone, onEdit, onStage, pending }: {
  source: NativeSkinSource; boneId: string; onBone(id: string): void
  onEdit(source: NativeSkinSource, label: string): void; onStage(source: NativeSkinSource): void; pending: boolean
}) {
  const bone = resolveNativeBone(source, boneId)
  const helpers = source.fkHelperBoneIds ?? [], active = helpers.includes(bone.id)
  const missing = nativeFkTargets(source, bone.id, true).filter(id => !helpers.includes(id))
  return <section className={styles.rigTool} aria-label="FK Helpers">
    <h3 className="font-semibold">FK Helpers</h3>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={styles.rigToolButton} disabled={pending || active}
        onClick={() => onEdit(assignNativeFkHelpers(source, [bone.id], true), 'Add FK helper')}>Add FK Helper</button>
      <button type="button" className={styles.rigToolButton} disabled={pending || !missing.some(id => id !== bone.id)}
        onClick={() => onEdit(assignNativeFkHelpers(source, missing, true), 'Add branch FK helpers')}>Add Branch Helpers</button>
    </div>
    {helpers.length > 0 && <label className="block">FK helper
      <select className={styles.rigToolSelect} value={active ? bone.id : ''} onChange={e => onBone(e.target.value)}>
        <option value="" disabled>No helper on selected bone</option>
        {source.bones.filter(item => helpers.includes(item.id)).map(item => <option key={item.id} value={item.id}>{item.name} FK</option>)}
      </select>
    </label>}
    {active && <>
      <div className="grid grid-cols-3 gap-2">
        {(['x', 'y', 'z'] as const).map(axis => <ModelNumber key={axis} label={`FK ${axis.toUpperCase()} (°)`} layout="column"
          min={-10000} max={10000} step={1} value={bone.poseDelta.rotation[axis]}
          onChange={value => onStage(rotateNativeFkHelper(source, bone.id, axis, value))} />)}
      </div>
      <button type="button" className={styles.rigToolButton} disabled={pending}
        onClick={() => onEdit(assignNativeFkHelpers(source, [bone.id], false), 'Remove FK helper')}>Remove FK Helper</button>
    </>}
  </section>
}
