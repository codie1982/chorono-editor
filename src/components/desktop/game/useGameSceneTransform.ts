'use client'

import { useEffect, useMemo, useState } from 'react'
import { gameSceneTransformFrame, planGameSceneTransform, type GameSceneTransformPlan, type GameTransformTarget } from '@/lib/game/sceneTransforms'
import type { GameProjectSourceV1, Level } from '@/lib/game/types'
import type { GameSourceEdit } from './gameAuthoring'
import type { GameTransformOverlay } from './GameTransformGizmo'
import { defaultGameTransformRequest, hasGameTransformDelta,
  type GameSceneSnap, type GameTransformDraftRequest, type GameTransformTool } from './gameSceneTransformInput'

const toolCommands = { move: 'Move', rotate: 'Rotate', scale: 'Scale' }

interface TransformDraft {
  readonly source: GameProjectSourceV1
  readonly levelId: string
  readonly target: GameTransformTarget
  readonly request: GameTransformDraftRequest
  readonly snap: GameSceneSnap
  readonly optionsOpen: boolean
}

interface PointerDraft {
  readonly owner: TransformDraft
  readonly request?: GameTransformDraftRequest
}

/** Stage one transform against a single Game revision. Numeric fields and a
 * captured pointer request the same planner and publish the same source
 * contract. Changing level, selection, view or source abandons any stale draft. */
export function useGameSceneTransform({ source, level, target, editable, onEdit }: {
  source?: GameProjectSourceV1
  level?: Level
  target?: GameTransformTarget
  editable: boolean
  onEdit: GameSourceEdit
}) {
  const [draft, setDraft] = useState<TransformDraft>()
  const [pointer, setPointer] = useState<PointerDraft>()
  const active = editable && draft?.source === source && draft?.levelId === level?.id && draft?.target === target ? draft : undefined
  const drag = pointer?.owner === active ? pointer : undefined
  const request = drag?.request ?? active?.request
  const dirty = !!request && hasGameTransformDelta(request)
  const activeTarget = active?.target
  const basis = useMemo(() => {
    if (!activeTarget || !level) return
    try { return { frame: gameSceneTransformFrame(level, activeTarget) } }
    catch (error) { return { error: error instanceof Error ? error.message : String(error) } }
  }, [activeTarget, level])
  const candidate = useMemo(() => {
    if (!active || !request || !dirty || basis?.error) return
    try { return { plan: planGameSceneTransform(active.source, active.levelId, active.target, request) } }
    catch (error) { return { error: error instanceof Error ? error.message : String(error) } }
  }, [active, basis?.error, dirty, request])
  const plan = candidate?.plan

  useEffect(() => {
    if (draft && !active) setDraft(undefined)
    if (pointer && !drag) setPointer(undefined)
  }, [active, draft, drag, pointer])

  /** Open a clean draft pinned to the current independent-root selection. */
  const open = (kind: GameTransformTool) => {
    if (!editable || !source || !level || !target) return
    setDraft({ source, levelId: level.id, target, request: defaultGameTransformRequest(kind), snap: 'off', optionsOpen: true })
  }

  /** Update either the prepared command or a gesture preference without touching source. */
  const change = (values: Partial<Pick<TransformDraft, 'request' | 'snap' | 'optionsOpen'>>) => {
    if (active && !drag) setDraft({ ...active, ...values })
  }

  /** Release both draft scopes and leave the selection unchanged. */
  const cancel = () => {
    setPointer(undefined)
    setDraft(undefined)
  }

  /** Confirm a valid preview once and leave the same tool ready for repeated use. */
  const publish = (owner: TransformDraft, staged: GameSceneTransformPlan, next: GameTransformDraftRequest) => {
    if (staged.source === staged.baseSource) return
    const label = next.kind === 'pivot' ? 'Set Actor pivot' : `${toolCommands[next.kind]} ${typeof owner.target === 'string' ? 'Actor' : 'Actors'}`
    if (onEdit(label, current => {
      if (current !== staged.baseSource) throw new Error('The selection changed. Reopen the transform to edit the current source.')
      return staged.source
    }) === false) return
    setDraft({ ...owner, source: staged.source, request: defaultGameTransformRequest(next.kind, next.space) })
  }

  /** Resolve the last captured pointer sample, even if React has yet to present it. */
  const finish = (next: GameTransformDraftRequest) => {
    setPointer(undefined)
    if (!active || !hasGameTransformDelta(next)) return
    try {
      publish(active, next === request && plan ? plan : planGameSceneTransform(active.source, active.levelId, active.target, next), next)
    } catch {
      // Keep the rejected request visible so its Actor-specific diagnostic can
      // be corrected on the numeric path without modifying the source.
      setDraft({ ...active, request: next, optionsOpen: true })
    }
  }

  const overlay: GameTransformOverlay | undefined = active && basis?.frame && {
    request: active.request, snap: active.snap, frame: basis.frame, pivotPreview: plan?.pivotWorld,
    canStart: !hasGameTransformDelta(active.request),
    onStart: () => setPointer({ owner: active }),
    onPreview: next => setPointer(current => current?.owner === active ? { ...current, request: next } : current),
    onCommit: finish,
    onCancel: () => setPointer(undefined),
    onShowOptions: () => change({ optionsOpen: true }),
  }
  const fieldState = active && request && {
    request, dirty, snap: active.snap, optionsOpen: active.optionsOpen, dragging: !!drag, error: basis?.error ?? candidate?.error,
    summary: plan?.entities.length ? `${plan.entities.length} affected` : undefined,
  }
  return {
    open, change, cancel, overlay, fieldState,
    preview: plan && plan.entities.length ? plan : undefined,
    apply: () => { if (active && !drag && request && plan) publish(active, plan, request) },
  }
}
