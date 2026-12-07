'use client'

import { useMemo, type ReactNode } from 'react'
import type { Model3DData } from '@/lib/model3d/types'
import type { PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import { nativeSkinInputMesh } from '@/lib/model3d/modeling/organic/nativeSkinCommands'
import { nativeSkinRecord } from '@/lib/model3d/modeling/organic/nativeRigState'
import { createNativeSkin } from '@/lib/model3d/modeling/organic/nativeSkinBinding'
import type { NativeSkinSource } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import { modelMeasurement } from '@/lib/model3d/measurement/modelMeasurement'
import type { ModelAnimationTask } from '../ModelAnimationTasks'
import type { WeightPaintControls } from './ModelWeightBrushControls'
import type { useNativeLoopChain } from './useNativeLoopChain'
import { ModelLoopChainControls } from './ModelLoopChainControls'
import { ModelNativeFkHelpers } from './ModelNativeFkHelpers'
import { ModelNativeSkinSettings } from './ModelNativeSkinSettings'
import type { NativeSkinTestPoseControls } from './useNativeSkinTestPose'
import styles from '../ModelTaskWorkspace.module.css'

const button = 'rounded border border-[var(--desktop-line,#32445d)] px-2 py-1.5 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300 disabled:opacity-50'

/** Show native Skin controls for the Animation task. The shared model draft
 * owns the reversible preview and the source command. */
export function ModelNativeRigWorkspace({ data, object, task, boneId, onBone, disabled, preview, onStage, onAdd, onRemove, weightPaint, loopTool, testPose, manualControls, moveError }: {
  data: Model3DData; object: PrimitiveObject; task: Exclude<ModelAnimationTask, 'motion'>; boneId: string
  onBone(id: string): void; disabled: boolean
  preview: { active: boolean; value?: NativeSkinSource; error?: string; commit(): void; cancel(): void }
  weightPaint?: WeightPaintControls
  testPose?: NativeSkinTestPoseControls
  manualControls?: ReactNode
  moveError?: string
  loopTool?: ReturnType<typeof useNativeLoopChain>
  onStage(source: NativeSkinSource): void; onAdd(source: NativeSkinSource, label?: string): void; onRemove(): void
}) {
  const mesh = useMemo(() => nativeSkinInputMesh(object), [object])
  const source = preview.value ?? nativeSkinRecord(object)?.settings.source
  return <section aria-label="Native rig" data-model-command-preview className={styles.panel}>
    <header className={styles.panelHeader}><h2>{object.name}</h2><p>Native Skin</p></header>
    <fieldset className="min-w-0 space-y-3 p-3 text-xs" disabled={disabled}>
      {task === 'skeleton' && manualControls}
      {moveError && <p role="alert" className="text-amber-200">{moveError}</p>}
      {loopTool && <ModelLoopChainControls tool={loopTool} />}
      {!loopTool?.draft && (source ? <>
        <ModelNativeSkinSettings source={source} mesh={mesh} measure={modelMeasurement(data)}
          task={task} boneId={boneId} onBone={onBone} onChange={onStage} weightPaint={weightPaint} testPose={testPose} />
        {task === 'skeleton' && <ModelNativeFkHelpers source={source} boneId={boneId} onBone={onBone}
          onEdit={onAdd} onStage={onStage} pending={preview.active} />}
      </> : <>
        <p>Create a two-bone rest rig and bind the primitive to its root.</p>
        <button type="button" className={button} onClick={() => onAdd(createNativeSkin(mesh))}>{manualControls ? 'Create starter rig' : 'Add Skin'}</button>
      </>)}
      {preview.active ? <div className="flex flex-wrap items-center gap-2">
        {preview.error && <p role="alert" className="basis-full text-amber-200">{preview.error}</p>}
        <button type="button" className={button} disabled={!!preview.error} onClick={preview.commit}>Commit rig</button>
        <button type="button" className={button} onClick={preview.cancel}>Cancel rig</button>
      </div> : source && task === 'skeleton' && !loopTool?.draft && <button type="button" className={button} onClick={onRemove}>Remove Skin</button>}
    </fieldset>
  </section>
}
