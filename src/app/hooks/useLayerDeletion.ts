'use client'

import { useCallback, useState, type RefObject } from 'react'
import { makeDeleteLayersCmd } from '@/lib/editor/commands-layer'
import { makeDeleteLayersWithMediaCmd, planLayerMediaDeletion } from '@/lib/editor/commands-linked-media'
import { toast } from '@/lib/toast/toast'
import type { ChronoScene, Layer } from '@/lib/types'
import type { EditorStateReturn } from './useEditorState'

interface PendingDeletion extends ReturnType<typeof planLayerMediaDeletion> {
  readonly document: AbortSignal
  readonly scene: ChronoScene
  readonly rootIds: readonly string[]
  readonly label: string
}

/** Route deliberate scene-layer deletion through media consent. Cut keeps its
 * media for Paste. Dialog choices are bound to the original document and
 * recheck sharing before the command publishes any source change. */
export function useLayerDeletion(editor: EditorStateReturn, desktop: boolean, clipboard: RefObject<Layer[]>,
  onRemoved: (valid: ReadonlySet<string>) => void) {
  const [pending, setPending] = useState<PendingDeletion>()
  const { getCommittedHistory, getDocumentSignal, isTransactionActive, dispatchCommand } = editor
  const commit = useCallback((scene: ChronoScene, rootIds: readonly string[], label: string, mediaIds: readonly string[] = []) => {
    dispatchCommand(mediaIds.length ? makeDeleteLayersWithMediaCmd(scene, rootIds, mediaIds, label) : makeDeleteLayersCmd(rootIds, label))
    onRemoved(new Set(getCommittedHistory().present.layers.map(layer => layer.id)))
  }, [dispatchCommand, getCommittedHistory, onRemoved])

  const request = useCallback((ids: readonly string[], keepMedia = false) => {
    if (isTransactionActive()) return
    const history = getCommittedHistory(), scene = history.present, requested = new Set(ids)
    const roots = scene.layers.filter(layer => requested.has(layer.id) && !(layer.type === 'audio' && layer.locked))
    if (!roots.length) return
    const rootIds = roots.map(layer => layer.id)
    const label = roots.length === 1 ? `Delete ${roots[0].name}` : `Delete ${roots.length} layers`
    if (desktop && !keepMedia) {
      const media = planLayerMediaDeletion(history, rootIds, clipboard.current ?? [])
      if (media.removable.length || media.retained.length) {
        setPending({ ...media, document: getDocumentSignal(), scene, rootIds, label })
        return
      }
    }
    commit(scene, rootIds, label)
  }, [isTransactionActive, getCommittedHistory, desktop, clipboard, getDocumentSignal, commit])

  const resolve = (removeMedia: boolean) => {
    if (!pending) return
    setPending(undefined)
    const history = getCommittedHistory()
    if (pending.document.aborted || pending.document !== getDocumentSignal() || history.present !== pending.scene || isTransactionActive()) {
      toast.warning('The scene changed. Select the layers again before deleting.')
      return
    }
    const mediaIds = removeMedia ? planLayerMediaDeletion(history, pending.rootIds, clipboard.current ?? []).removable
      .filter(asset => pending.removable.some(shown => shown.id === asset.id)).map(asset => asset.id) : []
    commit(history.present, pending.rootIds, pending.label, mediaIds)
    if (removeMedia && mediaIds.length < pending.removable.length) toast.info('Media still available elsewhere was kept.')
  }

  return { request, pending: pending && pending.document === getDocumentSignal() && !pending.document.aborted ? pending : undefined,
    resolve, cancel: () => setPending(undefined) }
}
