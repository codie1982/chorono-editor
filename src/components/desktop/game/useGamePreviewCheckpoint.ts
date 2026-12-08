'use client'

import { useEffect, useRef, useState } from 'react'
import { createGameCheckpointStorage, GAME_CHECKPOINT_SLOTS, GameCheckpointStore,
  type GameCheckpointLoadResult, type GameCheckpointSnapshot } from '@/lib/game/save'
import type { GameProjectSourceV1 } from '@/lib/game/types'

export interface GamePreviewCheckpointScope {
  readonly projectId: string
  readonly gameId: string
  readonly project: GameProjectSourceV1
}

type SlotStatus = GameCheckpointLoadResult['status'] | 'checking' | 'unavailable'
type SlotSummary = { status: 'unavailable' } | GameCheckpointLoadResult
const messages: Record<SlotStatus, string> = {
  checking: 'Checking for a checkpoint…',
  empty: 'No checkpoint yet.',
  incompatible: 'The checkpoint level or spawn is unavailable.',
  corrupt: 'The checkpoint is damaged.',
  unsupported: 'The checkpoint was written by an unsupported version.',
  unavailable: 'Preview checkpoint storage is unavailable.',
  ready: 'Checkpoint available.',
  recovered: 'The checkpoint is damaged. A previous verified save is available.',
}

/** Own the preview slot list and selected slot for one project/game. A closed
 * menu cancels its read, and a stale read cannot start a new world. Saves and
 * explicit recovery commit against the observed generation in storage. */
export function useGamePreviewCheckpoint(scope: GamePreviewCheckpointScope | undefined, menuOpen: boolean) {
  const connection = useRef<{ store: GameCheckpointStore; lifetime: AbortController }>()
  const restoring = useRef<AbortController>()
  const refresh = useRef<AbortController>()
  const writing = useRef(false)
  const [slotId, setSlotId] = useState<string>(GAME_CHECKPOINT_SLOTS[0].id)
  const [slots, setSlots] = useState<Readonly<Record<string, SlotSummary>>>({})
  const [saving, setSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState<string>()
  const projectId = scope?.projectId, gameId = scope?.gameId, project = scope?.project

  useEffect(() => {
    setSaveStatus(undefined)
    setSaving(false)
    setSlots({})
    if (!project || !projectId || !gameId) return
    const lifetime = new AbortController()
    const storage = createGameCheckpointStorage()
    try { connection.current = { store: new GameCheckpointStore(storage, { namespace: 'preview', projectId, gameId }, project), lifetime } }
    catch { storage.close() }
    return () => {
      lifetime.abort()
      storage.close()
      connection.current = undefined
      writing.current = false
    }
  }, [projectId, gameId, project])

  /** Abort startup reads without cancelling a save already issued by the user. */
  const cancel = () => { restoring.current?.abort(); restoring.current = undefined }

  /** List all slots concurrently while keeping one revision of the Game. */
  const listSlots = async () => {
    refresh.current?.abort()
    const request = new AbortController()
    refresh.current = request
    const current = connection.current
    const signal = current ? AbortSignal.any([request.signal, current.lifetime.signal]) : request.signal
    const values = await Promise.all(GAME_CHECKPOINT_SLOTS.map(async ({ id }): Promise<[string, SlotSummary]> => {
      try { if (current) return [id, await current.store.load(id, signal)] }
      catch { /* Preserve the other slot summaries if one slot is unavailable. */ }
      return [id, { status: 'unavailable' }]
    }))
    if (!signal.aborted) setSlots(Object.fromEntries(values))
  }

  useEffect(() => {
    if (menuOpen) {
      setSaveStatus(undefined)
      void listSlots()
    }
    return () => { refresh.current?.abort(); cancel() }
    // The connection above is keyed to this exact source revision.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuOpen, projectId, gameId, project])

  /** Feedback describes the active slot, so discard the last slot's message. */
  const selectSlot = (id: string) => {
    setSlotId(id)
    setSaveStatus(undefined)
  }

  /** Revalidate the selected slot at activation. A damaged head requires the
   * explicit Recover Previous command before Continue can admit a world. */
  const read = async (): Promise<GameCheckpointSnapshot | undefined> => {
    const current = connection.current
    if (!current || restoring.current) return
    const request = new AbortController()
    restoring.current = request
    const signal = AbortSignal.any([request.signal, current.lifetime.signal])
    try {
      const value = await current.store.load(slotId, signal)
      if (signal.aborted) return
      setSlots(previous => ({ ...previous, [slotId]: value }))
      if (value.status === 'ready') return value.snapshot
    } catch {
      if (!signal.aborted) setSlots(previous => ({ ...previous, [slotId]: { status: 'unavailable' } }))
    } finally { if (restoring.current === request) restoring.current = undefined }
  }

  /** Save a committed tick or promote the last verified backup to a new head. */
  const write = async (snapshot?: GameCheckpointSnapshot) => {
    const current = connection.current
    if (!current || writing.current) return
    writing.current = true
    setSaving(true)
    setSaveStatus(snapshot ? 'Saving checkpoint…' : 'Recovering previous checkpoint…')
    const { signal } = current.lifetime
    try {
      const before = await current.store.load(slotId, signal)
      const result = snapshot ? await current.store.save(slotId, snapshot, before.generation, signal)
        : await current.store.recoverPrevious(slotId, before.generation, signal)
      if (!signal.aborted) {
        setSaveStatus(result.status === 'saved' ? snapshot ? 'Checkpoint saved.' : 'Previous checkpoint recovered.'
          : `Checkpoint ${snapshot ? 'save' : 'recovery'} did not complete (${result.status}).`)
        await listSlots()
      }
    } catch { if (!signal.aborted) setSaveStatus('Could not update the checkpoint.') }
    finally {
      if (!signal.aborted) { writing.current = false; setSaving(false) }
    }
  }

  const selected = slots[slotId]
  return { slotId, selectSlot, slots, canContinue: selected?.status === 'ready', canRecover: selected?.status === 'recovered',
    message: messages[selected?.status ?? 'checking'], saveStatus, storageReady: !!connection.current, saving,
    cancel, read, write }
}
