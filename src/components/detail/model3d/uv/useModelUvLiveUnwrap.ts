'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { UvPin, UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import type { UvTopology } from '@/lib/model3d/uv/uvTopology'
import { uvLivePinHandles, type LiveUvPinHandle } from '@/lib/model3d/uv/unwrap/uvLivePinHandles'
import { LiveUvUnwrapClient, type LiveUvSolveEvent } from '@/lib/model3d/uv/unwrap/LiveUvUnwrapClient'
import { moveUvPinTargets } from '@/lib/model3d/uv/unwrap/liveUvUnwrapProtocol'
import type { UvSolveQuality } from '@/lib/model3d/uv/unwrap/sparseLeastSquares'
import type { UvUnwrapResult } from '@/lib/model3d/uv/unwrap/unwrapModelUv'

interface LivePinState {
  readonly scope: string
  readonly basis: ChronoScene
  readonly handle: LiveUvPinHandle
  readonly target: UvPoint
  readonly busy: boolean
  readonly canApply: boolean
  readonly error?: string
}
interface Session {
  client: LiveUvUnwrapClient
  basis: ChronoScene
  scope: string
  handle: LiveUvPinHandle
  pins: Readonly<Record<string, UvPin>>
  latest: number
  topology: UvTopology
  autoCut: boolean
  aspect?: readonly [number, number]
}
const emptyPins = Object.freeze({})

/** Manage one private pin-move session over the current committed source.
 * Result identity binds the worker, input sample, mesh/channel and revision.
 * The UV preview remains isolated until the toolbar's single Apply command. */
export function useModelUvLiveUnwrap({ draft, basis, scope, enabled, disabled, topology, pins = emptyPins, autoCut, aspect, onBegin, onPreview, onCancel }: {
  draft: EditorStateReturn
  basis: ChronoScene
  scope: string
  enabled: boolean
  disabled: boolean
  topology?: UvTopology
  pins?: Readonly<Record<string, UvPin>>
  autoCut: boolean
  aspect?: readonly [number, number]
  onBegin(): void
  onPreview(result: UvUnwrapResult, pins: Readonly<Record<string, UvPin>>): void
  onCancel(): void
}) {
  const session = useRef<Session>()
  const [state, setState] = useState<LivePinState>()
  const [setupError, setSetupError] = useState<{ scope: string; message: string }>()
  const handles = useMemo(() => enabled && !disabled && topology ? uvLivePinHandles(topology, pins) : [], [enabled, disabled, topology, pins])
  const latest = useRef({ scope, basis, enabled, disabled, topology, autoCut, aspect, onPreview, onCancel })
  latest.current = { scope, basis, enabled, disabled, topology, autoCut, aspect, onPreview, onCancel }

  /** Release the worker and remove the isolated live preview. */
  const cancel = () => {
    session.current?.client.dispose()
    session.current = undefined
    setState(undefined)
    setSetupError(undefined)
    latest.current.onCancel()
  }
  useEffect(() => {
    const owner = session.current ?? state
    const job = session.current
    if (owner && (owner.scope !== scope || owner.basis !== basis || !enabled || disabled
      || job && (job.topology !== topology || job.autoCut !== autoCut || job.aspect !== aspect))) cancel()
  }, [scope, basis, enabled, disabled, topology, autoCut, aspect, state])
  useEffect(() => () => session.current?.client.dispose(), [])
  useEffect(() => {
    if (!state) return
    /** Escape cancels a pending pin move, even after the pointer is released. */
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      cancel()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [!!state])

  /** Publish only the newest solve from the active draft. A failed candidate
   * keeps the last valid draw copy visible, with Apply disabled. */
  const receive = (owner: Session, event: LiveUvSolveEvent) => {
    const now = latest.current
    if (session.current !== owner) return
    if (now.scope !== owner.scope || now.basis !== owner.basis || !now.enabled || now.disabled
      || now.topology !== owner.topology || now.autoCut !== owner.autoCut || now.aspect !== owner.aspect
      || draft.getCommittedScene() !== owner.basis || draft.isTransactionActive()) { cancel(); return }
    if (event.kind === 'failed') {
      owner.client.dispose()
      session.current = undefined
      setState(current => current && { ...current, busy: false, canApply: false, error: event.message })
      return
    }
    if (event.solve.id !== owner.latest) return
    const base = { scope: owner.scope, basis: owner.basis, handle: owner.handle, target: event.solve.target, busy: false, canApply: false }
    if (event.kind === 'invalid') {
      setState({ ...base, error: event.message })
      return
    }
    try {
      const next = moveUvPinTargets(owner.pins, owner.handle.pinIds, event.solve.target)
      now.onPreview(event.result, next)
      setState({ ...base, canApply: event.solve.quality === 'final' && event.result.converged })
    } catch (error) {
      setState({ ...base, error: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Submit a pointer or numeric target. The first target prepares its UV
   * islands once; subsequent targets use the same private worker. */
  const move = (id: string, target: UvPoint, quality: UvSolveQuality) => {
    if (!enabled || !topology || disabled || draft.isTransactionActive() || draft.getCommittedScene() !== basis) return
    const handle = handles.find(item => item.id === id)
    if (!handle) return
    let owner = session.current
    if (owner && (owner.handle.id !== id || owner.scope !== scope || owner.basis !== basis)) {
      cancel()
      owner = undefined
    }
    if (!owner) {
      try {
        const client = new LiveUvUnwrapClient({
          request: { topology, faceIds: handle.faceIds, autoCut, aspect, pins }, cornerIds: handle.pinIds,
        }, event => { if (owner) receive(owner, event) })
        owner = { client, scope, basis, handle, pins, topology, autoCut, aspect, latest: 0 }
        session.current = owner
        onBegin()
      } catch (error) {
        setSetupError({ scope, message: error instanceof Error ? error.message : String(error) })
        return
      }
    }
    setSetupError(undefined)
    setState({ scope, basis, handle, target, busy: true, canApply: false })
    owner.latest = owner.client.update(target, quality)
  }
  const valid = enabled && !disabled && state?.basis === basis && state.scope === scope
  return {
    handles,
    state: valid ? state : undefined,
    error: enabled && setupError?.scope === scope ? setupError.message : undefined,
    move, cancel,
  }
}
