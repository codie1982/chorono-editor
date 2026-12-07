'use client'

import { useEffect, useRef, useState } from 'react'
import type { Model3DData } from '@/lib/model3d/types'
import { nativeSkinRecord } from '@/lib/model3d/modeling/organic/nativeRigState'
import { evaluateNativeSkinTestFrame } from '@/lib/model3d/modeling/organic/NativeSkinTestWorker'
import type { NativeSkinTestPose } from '@/lib/model3d/modeling/organic/nativeSkinTestPose'

export interface NativeSkinTestPoseControls {
  readonly test?: NativeSkinTestPose
  readonly error?: string
  start(boneId: string): void
  update(patch: Partial<Pick<NativeSkinTestPose, 'axis' | 'angle'>>): void
  stop(): void
}

interface Sample {
  frame: Model3DData
  objectId: string
  boneId: string
  data?: Model3DData
  error?: string
}

/** Hold a view-local test on the joint selected at start. The Skin brush can
 * select another bone and continue to edit the unposed source while every
 * drawn frame shares the latest sampled pose across all panes. Only a result
 * belonging to the current input frame and owner is published. One in-flight
 * sample runs to completion while newer input replaces the next request.
 * Leaving the frame, Skin owner, or test cancels the job and its worker. */
export function useNativeSkinTestPose(frame: Model3DData, objectId?: string): {
  data?: Model3DData
  controls: NativeSkinTestPoseControls
} {
  const [test, setTest] = useState<NativeSkinTestPose & { owner: string }>()
  const [sample, setSample] = useState<Sample>()
  const latest = useRef<NativeSkinTestPose>()
  const schedule = useRef<() => void>()
  const current = objectId && test?.owner === objectId ? test : undefined
  const source = current && nativeSkinRecord(frame.modeling?.objects.find(object => object.id === objectId))?.settings.source
  const active = source && current && source.bones.some(bone => bone.id === current.boneId) ? current : undefined
  const boneId = active?.boneId
  useEffect(() => {
    if (test && test !== active) setTest(undefined)
  }, [test, active])
  useEffect(() => { latest.current = active; schedule.current?.() }, [active])
  useEffect(() => {
    if (!boneId || !objectId) { setSample(undefined); return }
    const abort = new AbortController()
    const key = { frame, objectId, boneId }
    let requested: NativeSkinTestPose | undefined
    let queued: number | undefined
    let running = false
    const requestSample = () => {
      if (abort.signal.aborted || running || queued !== undefined || !latest.current || latest.current === requested) return
      queued = requestAnimationFrame(() => {
        queued = undefined
        const angle = latest.current
        if (!angle || angle.boneId !== boneId) return
        requested = angle
        running = true
        void evaluateNativeSkinTestFrame(frame, objectId, angle, abort.signal).then(data => {
          if (!abort.signal.aborted) setSample({ ...key, data })
        }, error => {
          if (!abort.signal.aborted) {
            const reason = error instanceof Error ? error.message : String(error)
            setSample({ ...key, error: `Showing the current scene pose. ${reason}` })
          }
        }).finally(() => { running = false; requestSample() })
      })
    }
    schedule.current = requestSample
    requestSample()
    return () => {
      abort.abort()
      if (queued !== undefined) cancelAnimationFrame(queued)
      schedule.current = undefined
    }
  }, [boneId, objectId, frame])
  const result = active && sample?.frame === frame && sample.objectId === objectId && sample.boneId === active.boneId ? sample : undefined
  return {
    data: result?.data,
    controls: {
      test: active,
      error: result?.error,
      start(boneId) { if (objectId) setTest({ owner: objectId, boneId, axis: 'z', angle: 90 }) },
      update(patch) {
        setTest(value => value?.owner === objectId && value
          && (patch.angle !== undefined && patch.angle !== value.angle || patch.axis !== undefined && patch.axis !== value.axis)
          ? { ...value, ...patch } : value)
      },
      stop() { setTest(undefined) },
    },
  }
}
