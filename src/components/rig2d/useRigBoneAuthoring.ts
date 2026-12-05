'use client'

import { useEffect, useState } from 'react'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { OverrideMap } from '@/lib/evaluator'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import { makeCreateRigBoneCommand, makeCreateRigIKTargetCommand, orderRigBonePair } from '@/lib/rig2d/boneAuthoring'
import type { ChronoScene } from '@/lib/types'

interface Options {
  available: boolean
  drawingToolSelected: boolean
  document: AbortSignal
  scene: ChronoScene
  selection: ReadonlySet<string>
  parentId?: string
  scope: ReadonlySet<string> | null
  timeMs: number
  overrides: OverrideMap
  getScene(): ChronoScene
  isBusy(): boolean
  dispatch(command: EditorCommand): void
  prepareCanvas(): void
  selectBone(id: string): void
  poseTarget(id: string): void
}

/** Arms bone creation for one document and keeps viewport drafts outside source
 * history. Commits use the live scene and the displayed composition-time pose.
 * An isolation scope admits new siblings only under a visible parent. */
export function useRigBoneAuthoring(options: Options) {
  const { available, drawingToolSelected, document, scene, selection, parentId, scope, timeMs, overrides } = options
  const [armed, setArmed] = useState<{ document: AbortSignal; parentId?: string } | null>(null)
  const [error, setError] = useState('')
  const active = available && drawingToolSelected && armed?.document === document && !document.aborted
  useEffect(() => {
    if (!available || !drawingToolSelected) setArmed(null)
  }, [available, drawingToolSelected])
  useEffect(() => { setArmed(null); setError('') }, [document])

  const cancel = () => { setArmed(null); setError('') }
  const toggle = () => {
    if (active) { cancel(); return }
    if (!available || document.aborted || options.isBusy()) return
    options.prepareCanvas()
    setError('')
    setArmed({ document, parentId })
  }

  const commit = (start: Vec2, end: Vec2, driverId?: string) => {
    if (!active || options.isBusy()) return
    const current = options.getScene()
    const driver = driverId ? current.layers.find(layer => layer.id === driverId) : undefined
    const parent = driverId ? driver?.parentId : armed.parentId
    try {
      if (scope && (!parent || !scope.has(parent))) throw new Error('Isolate the containing group to add bones here.')
      const { command, boneId } = makeCreateRigBoneCommand(current, { start, end, parentId: parent, driverId, timeMs }, overrides)
      options.dispatch(command)
      options.selectBone(boneId)
      setError('')
      return boneId
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }

  const selectedIds = Array.from(selection)
  const canAddIK = !!orderRigBonePair(scene, selectedIds)
  const addIK = () => {
    if (!canAddIK || active || !available || document.aborted || options.isBusy()) return
    try {
      const current = options.getScene()
      const parent = current.layers.find(layer => layer.id === selectedIds[0])?.parentId
      if (scope && (!parent || !scope.has(parent))) throw new Error('Isolate the containing group to add an IK target here.')
      const { command, targetId } = makeCreateRigIKTargetCommand(current, { boneIds: selectedIds, timeMs }, overrides)
      options.dispatch(command)
      setError('')
      options.poseTarget(targetId)
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }

  return { active, toggle, cancel, commit, canAddIK, addIK, error }
}
