'use client'

import { useEffect, useMemo, useState } from 'react'
import type { Model3DData } from '@/lib/model3d/types'
import { nativeSkinRecord } from '@/lib/model3d/modeling/organic/nativeRigState'
import { previewNativeSkinTestPose, type NativeSkinTestPose } from '@/lib/model3d/modeling/organic/nativeSkinTestPose'

export interface NativeSkinTestPoseControls {
  readonly test?: NativeSkinTestPose
  readonly error?: string
  start(boneId: string): void
  update(patch: Partial<Pick<NativeSkinTestPose, 'axis' | 'angle'>>): void
  stop(): void
}

/** Hold a view-local test on the joint selected at start. The Skin brush can
 * select another bone and continue to edit the unposed source while every
 * drawn frame samples the test over the latest staged or committed weights.
 * Leaving the current Skin owner discards the test without a history edit. */
export function useNativeSkinTestPose(frame: Model3DData, objectId?: string): {
  data?: Model3DData
  controls: NativeSkinTestPoseControls
} {
  const [test, setTest] = useState<NativeSkinTestPose & { owner: string }>()
  const current = objectId && test?.owner === objectId ? test : undefined
  const source = current && nativeSkinRecord(frame.modeling?.objects.find(object => object.id === objectId))?.settings.source
  const active = source && current && source.bones.some(bone => bone.id === current.boneId) ? current : undefined
  useEffect(() => {
    if (test && test !== active) setTest(undefined)
  }, [test, active])
  const result = useMemo(() => {
    if (!active || !objectId) return {}
    try { return { data: previewNativeSkinTestPose(frame, objectId, active) } }
    catch (error) { return { error: error instanceof Error ? error.message : String(error) } }
  }, [active, objectId, frame])
  return {
    data: result.data,
    controls: {
      test: active,
      error: result.error,
      start(boneId) { if (objectId) setTest({ owner: objectId, boneId, axis: 'z', angle: 90 }) },
      update(patch) { setTest(value => value?.owner === objectId && value ? { ...value, ...patch } : value) },
      stop() { setTest(undefined) },
    },
  }
}
