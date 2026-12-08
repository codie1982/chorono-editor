'use client'

import { useEffect, useMemo, useState } from 'react'
import type { GameTransformTarget } from '@/lib/game/sceneTransforms'
import type { GameProjectSourceV1 } from '@/lib/game/types'
import type { GameSourceEdit } from './gameAuthoring'
import { planGamePlacement, type GamePlacementRequest } from './gamePlacementTools'

const labels: Record<GamePlacementRequest['kind'], string> = {
  clone: 'Clone Actor', array: 'Array Actors', mirror: 'Mirror Actor',
}

interface Draft {
  source: GameProjectSourceV1
  levelId: string
  target: GameTransformTarget
  request: GamePlacementRequest
}

/** Keep one reversible Scene tool preview pinned to its starting source and selection.
 * The same candidate drives the canvas and the single editor command. A source
 * edit, selection change, or exit from Scene invalidates the draft.
 */
export function useGamePlacement({ source, levelId, target, editable, onEdit, onSelect }: {
  source?: GameProjectSourceV1; levelId?: string; target?: GameTransformTarget; editable: boolean
  onEdit: GameSourceEdit; onSelect(id: string): void
}) {
  const [draft, setDraft] = useState<Draft>()
  const active = editable && draft?.source === source && draft?.levelId === levelId && draft?.target === target ? draft : undefined
  const candidate = useMemo(() => {
    if (!active) return
    try { return { plan: planGamePlacement(active.source, active.levelId, active.target, active.request) } }
    catch (error) { return { error: error instanceof Error ? error.message : String(error) } }
  }, [active])
  useEffect(() => {
    if (draft && !active) setDraft(undefined)
  }, [active, draft])

  /** Capture the selected authored Actors and their current Game source. */
  const open = (request: GamePlacementRequest) => {
    if (source && levelId && target && editable && (request.kind === 'mirror' || typeof target === 'string')) {
      setDraft({ source, levelId, target, request })
    }
  }

  /** Change options for the open preview without editing project history. */
  const change = (request: GamePlacementRequest) => {
    if (active && request.kind === active.request.kind) setDraft({ ...active, request })
  }

  /** Drop the preview and its provisional identities. */
  const cancel = () => setDraft(undefined)

  /** Publish only the validated candidate for the current editor revision. */
  const apply = () => {
    if (!active || !candidate?.plan) return
    const plan = candidate.plan
    const label = typeof active.target === 'string' ? labels[active.request.kind] : 'Mirror Actors'
    if (onEdit(label, current => {
      if (current !== plan.baseSource) throw new Error('The scene changed. Reopen the tool to preview the current selection.')
      return plan.source
    }) === false) return
    cancel()
    if (active.request.kind === 'clone') onSelect(plan.rootId)
  }

  const plan = candidate?.plan
  const summary = plan && (active?.request.kind === 'mirror'
    ? `${plan.totalActors} reflected`
    : `${plan.totalActors} total · ${plan.newActors} new actors · ${plan.newColliders} new colliders`)
  return { request: active?.request, plan, summary, error: candidate?.error, open, change, apply, cancel }
}
