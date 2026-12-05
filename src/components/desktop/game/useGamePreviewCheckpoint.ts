'use client'

import { useEffect, useRef, useState } from 'react'
import { GameCheckpointStore, IndexedDbGameCheckpointStorage, type GameCheckpointLoadResult, type GameCheckpointSnapshot } from '@/lib/game/save'
import type { GameProjectSourceV1 } from '@/lib/game/types'

export interface GamePreviewCheckpointScope {
  readonly projectId: string
  readonly gameId: string
  readonly project: GameProjectSourceV1
}

type CheckpointStatus = GameCheckpointLoadResult['status'] | 'checking' | 'unavailable'
const messages: Record<CheckpointStatus, string> = {
  checking: 'Checking for a checkpoint…',
  empty: 'No checkpoint yet.',
  incompatible: 'The checkpoint level or spawn is unavailable.',
  corrupt: 'The checkpoint is damaged.',
  unsupported: 'The checkpoint was written by an unsupported version.',
  unavailable: 'Preview checkpoint storage is unavailable.',
  ready: 'Checkpoint available.',
  recovered: 'Previous verified checkpoint available.',
}

/** Read and update one preview-only slot. Abort reads when the menu closes and
 * discard storage results from previous documents. Continue verifies again
 * against the pinned Game before handing the checkpoint to the caller. */
export function useGamePreviewCheckpoint(scope: GamePreviewCheckpointScope | undefined, menuOpen: boolean) {
  const connection = useRef<{ store: GameCheckpointStore; lifetime: AbortController }>()
  const attempt = useRef<{ request: AbortController; restoring: boolean }>()
  const writing = useRef(false)
  const [status, setStatus] = useState<CheckpointStatus>('checking')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState<string>()
  const projectId = scope?.projectId, gameId = scope?.gameId, project = scope?.project

  useEffect(() => {
    setSaveStatus(undefined)
    setSaving(false)
    if (!project || !projectId || !gameId) return
    const lifetime = new AbortController()
    const storage = new IndexedDbGameCheckpointStorage(globalThis.indexedDB)
    try { connection.current = { store: new GameCheckpointStore(storage, { namespace: 'preview', projectId, gameId }, project), lifetime } }
    catch { storage.close() }
    return () => {
      lifetime.abort()
      storage.close()
      connection.current = undefined
      writing.current = false
    }
  }, [projectId, gameId, project])

  /** Cancel only the menu request. An already-issued save belongs to the preview scope. */
  const cancel = () => {
    attempt.current?.request.abort()
    attempt.current = undefined
    setStatus('checking')
    setLoading(false)
  }

  /** Read the verified slot, optionally using the same result to restore a world. */
  const read = async (restore?: (snapshot: GameCheckpointSnapshot) => void) => {
    if (attempt.current) return
    const current = connection.current
    if (!current) { setStatus('unavailable'); return }
    const request = new AbortController()
    const signal = AbortSignal.any([request.signal, current.lifetime.signal])
    attempt.current = { request, restoring: !!restore }
    setStatus('checking')
    if (restore) setLoading(true)
    try {
      const result = await current.store.load('main', signal)
      if (signal.aborted) return
      setStatus(result.status)
      if ('snapshot' in result) restore?.(result.snapshot)
    } catch { if (!signal.aborted) setStatus('unavailable') }
    finally {
      if (attempt.current?.request === request) {
        attempt.current = undefined
        setLoading(false)
      }
    }
  }

  useEffect(() => {
    if (menuOpen) void read()
    return cancel
    // Operations use the connection for the committed project identity above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuOpen, projectId, gameId, project])

  /** Persist the detached tick with the observed generation as a write guard. */
  const save = async (snapshot: GameCheckpointSnapshot) => {
    const current = connection.current
    if (!current || writing.current) return
    writing.current = true
    setSaving(true)
    setSaveStatus('Saving checkpoint…')
    const { signal } = current.lifetime
    try {
      const before = await current.store.load('main', signal)
      const result = await current.store.save('main', snapshot, before.generation, signal)
      if (!signal.aborted) setSaveStatus(result.status === 'saved' ? 'Checkpoint saved.' : `Checkpoint was not saved (${result.status}).`)
    } catch { if (!signal.aborted) setSaveStatus('Could not save the checkpoint.') }
    finally {
      if (!signal.aborted) { writing.current = false; setSaving(false) }
    }
  }

  return { canContinue: status === 'ready' || status === 'recovered', loading, message: messages[status],
    saveStatus, storageReady: !!connection.current, saving, isRestoring: () => attempt.current?.restoring === true, cancel, read, save }
}
