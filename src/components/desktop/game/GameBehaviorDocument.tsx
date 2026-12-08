'use client'

import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { PanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import type { ChronoScene } from '@/lib/types/core'
import type { GameProjectSourceV1 } from '@/lib/game/types'
import { assertGameBehaviorGraph } from '@/lib/game/behavior'
import { GameBehaviorEditor } from './GameBehaviorEditor'
import { GameBehaviorTimelineEvents } from './GameBehaviorTimelineEvents'
import { GameCodeComponentEditor } from './GameCodeComponentEditor'
import type { GameBehaviorDebugBridge } from './gameBehaviorDebugBridge'
import type { GameSourceEdit } from './gameAuthoring'

/** Stable document identity and the control to restore after closing. */
export interface GameBehaviorDocumentRequest {
  readonly graphId: string
  readonly actorId?: string
  readonly levelId?: string
  readonly opener?: HTMLElement | null
  readonly preferLibraryCard?: boolean
  readonly focusNodeId?: string
  readonly focusRequest?: number
  readonly admissionDiagnostic?: { source: GameProjectSourceV1; message: string; nodeId: string; pinId?: string }
}

export type OpenGameBehaviorDocument = (request: GameBehaviorDocumentRequest) => void

const stopped = () => 'stopped' as const
const noSubscription = () => () => {}

/** Restrict a Visual Code command to its one existing graph record. Runtime
 * applies the separate compiled candidate only through explicit Reload. */
export function gameBehaviorDocumentEdit(source: GameProjectSourceV1 | undefined, graphId: string,
  update: Parameters<GameSourceEdit>[1]): GameProjectSourceV1 {
  const previous = source?.behaviorGraphs
  if (!source || !previous?.some(graph => graph.id === graphId)) throw new Error('The behavior graph is missing.')
  const proposed = update(source)
  const { behaviorGraphs: next, ...scopes } = proposed
  const { behaviorGraphs: _scope, ...originalScopes } = source
  if (!next || next.length !== previous.length
    || next.some((graph, index) => graph.id !== previous[index].id || (graph.id !== graphId && graph !== previous[index]))
    || Object.keys(scopes).length !== Object.keys(originalScopes).length
    || Object.keys(scopes).some(key => !Object.hasOwn(originalScopes, key)
      || scopes[key as keyof typeof scopes] !== originalScopes[key as keyof typeof scopes])) {
    throw new Error('Visual Code can edit only the open behavior graph.')
  }
  return proposed
}

/** Own one graph editor independently from dock layout. A detached invoker
 * gets its own native modal, and docking that panel returns the graph to main. */
export function GameBehaviorDocument({ request, source, compositions, gameId, debug, locked, onEdit, onClose, workspace }: {
  request: GameBehaviorDocumentRequest
  source: GameProjectSourceV1
  compositions?: ReadonlyMap<string, ChronoScene>
  workspace: RefObject<HTMLElement>
  gameId?: string
  debug?: GameBehaviorDebugBridge
  locked?: boolean
  onEdit: GameSourceEdit
  onClose(): void
}) {
  const [detachedClosed, setDetachedClosed] = useState(false)
  const mode = useSyncExternalStore(debug?.subscribe ?? noSubscription, debug?.getMode ?? stopped, stopped)
  const graph = source.behaviorGraphs?.find(item => item.id === request.graphId)
  const level = source.levels.find(item => item.id === request.levelId)
  const owner = request.opener?.ownerDocument
  const detachedWindow = !detachedClosed && owner && typeof document !== 'undefined' && owner !== document
    ? owner.defaultView : undefined

  useEffect(() => {
    if (!detachedWindow || detachedWindow.closed) return
    const restoreToWorkspace = () => setDetachedClosed(true)
    detachedWindow.addEventListener('pagehide', restoreToWorkspace, { once: true })
    return () => detachedWindow.removeEventListener('pagehide', restoreToWorkspace)
  }, [detachedWindow])

  /** Wait for native close and select the replacement opener after a dock remount. */
  const close = () => {
    onClose()
    const targetWindow = detachedWindow && !detachedWindow.closed ? detachedWindow : workspace.current?.ownerDocument.defaultView
    targetWindow?.requestAnimationFrame(() => {
      const targetDocument = targetWindow.document
      const replacement = request.actorId
        ? Array.from(targetDocument.querySelectorAll<HTMLButtonElement>('[data-game-visual-code-actor]'))
          .find(button => button.dataset.gameVisualCodeActor === request.actorId
            && button.dataset.gameVisualCodeLevel === request.levelId)
        : Array.from(targetDocument.querySelectorAll<HTMLButtonElement>('[data-library-item]'))
          .find(button => button.dataset.libraryItem === `behavior/${request.graphId}`)
      const candidates = request.preferLibraryCard ? [replacement, request.opener] : [request.opener, replacement]
      for (const candidate of candidates) {
        if (!candidate?.isConnected || candidate.ownerDocument !== targetDocument) continue
        candidate.focus({ preventScroll: true })
        if (targetDocument.activeElement === candidate) return
      }
      workspace.current?.focus({ preventScroll: true })
    })
  }

  if (!graph) return null
  const editingBlocked = mode === 'playing' || !!locked && mode !== 'paused'
  const edit: GameSourceEdit = (label, update) => {
    const currentMode = debug?.getMode() ?? 'stopped'
    if (currentMode === 'playing' || !!locked && currentMode !== 'paused') return false
    return onEdit(label, current => gameBehaviorDocumentEdit(current, request.graphId, update))
  }
  const editor = graph.code
    ? <GameCodeComponentEditor key={graph.id} graph={graph} debug={debug} canReload={mode === 'paused'} disabled={editingBlocked}
      animationEvents={<GameBehaviorTimelineEvents graph={graph} project={source} compositions={compositions} disabled={editingBlocked}
        onEdit={(label, update) => edit(label, current => {
          if (!current) throw new Error('The Game project is missing.')
          const previous = current.behaviorGraphs?.find(item => item.id === graph.id)
          if (!previous) throw new Error('The Code Component is missing.')
          const next = update(previous)
          assertGameBehaviorGraph(next)
          return { ...current, behaviorGraphs: current.behaviorGraphs!.map(item => item === previous ? next : item) }
        }) !== false} />}
      onClose={close} onEdit={edit} />
    : <GameBehaviorEditor graph={graph} source={source} compositions={compositions} level={level} actorId={request.actorId} gameId={gameId}
    focusNodeId={request.focusNodeId} focusRequest={request.focusRequest}
    admissionDiagnostic={request.admissionDiagnostic?.source === source ? request.admissionDiagnostic : undefined}
    disabled={editingBlocked} debug={debug} onClose={close} onEdit={edit} />
  return detachedWindow && !detachedWindow.closed && owner
    ? createPortal(<PanelOwnerDocument.Provider value={owner}>{editor}</PanelOwnerDocument.Provider>, owner.body)
    : editor
}
