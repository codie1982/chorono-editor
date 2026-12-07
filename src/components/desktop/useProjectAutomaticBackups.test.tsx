import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { initHistory } from '@/lib/editor/history'
import * as textOutput from '@/lib/export/text'
import type { DesktopProjects } from './desktopProjects'
import { useProjectAutomaticBackups } from './useProjectAutomaticBackups'

const MINUTE = 60_000
const SESSION = '24ce64c4-dafb-4fa2-9421-402fe08b3894'
const SAVED_AT = '2026-12-04T11:02:00.000Z'

/** Test a real portable output with controlled document state and a native
 * broker double. Advancing timers also settles async resource leases. */
async function startBackups(saved = true) {
  let input = { revision: 1, allowed: true, savedRevision: saved ? 1 : null as number | null }
  const save = vi.fn<DesktopProjects['saveAutomaticBackup']>(async () => ({ savedAt: SAVED_AT }))
  const broker = {
    backupPreferences: async () => ({ enabled: true, intervalMinutes: 1, retainedCopies: 2 }),
    latestAutomaticBackup: async () => null,
    saveAutomaticBackup: save,
  } as unknown as DesktopProjects
  let document = new AbortController()
  let controls!: ReturnType<typeof useProjectAutomaticBackups>
  let tree!: ReactTestRenderer
  function Harness() {
    controls = useProjectAutomaticBackups({ api: broker, projectKey: 'project', sessionId: SESSION,
      documentSignal: document.signal, revision: input.revision, savedRevision: input.savedRevision,
      canCapture: () => input.allowed, getRevision: () => input.revision,
      getCommittedHistory: () => {
        const scene = emptyScene()
        return initHistory({ ...scene, composition: { ...scene.composition, id: `Revision ${input.revision}` } })
      }, refreshTree: async () => undefined })
    return null
  }
  await act(async () => { tree = create(<Harness />) })
  return {
    save, get controls() { return controls },
    change: async (patch: Partial<typeof input>) => {
      input = { ...input, ...patch }
      await act(async () => { tree.update(<Harness />) })
    },
    switchDocument: async (revision: number) => {
      await act(async () => {
        document.abort()
        document = new AbortController()
        input = { ...input, revision }
        tree.update(<Harness />)
      })
    },
    advance: (milliseconds: number) => act(async () => { await vi.advanceTimersByTimeAsync(milliseconds) }),
    close: () => act(() => tree.unmount()),
  }
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

it('backs up the due committed revision after a blocked edit and resets timing on manual save', async () => {
  vi.useFakeTimers()
  const harness = await startBackups()
  try {
    await harness.advance(2 * MINUTE)
    expect(harness.save).not.toHaveBeenCalled()
    await harness.change({ revision: 2, allowed: false })
    await harness.advance(0)
    expect(harness.save).not.toHaveBeenCalled()
    await harness.change({ allowed: true })
    await harness.advance(5000)
    expect(harness.save).toHaveBeenCalledTimes(1)
    expect(JSON.parse(harness.save.mock.calls[0][1]).composition.id).toBe('Revision 2')
    expect(harness.controls.status).toEqual({ state: 'saved', lastSavedAt: SAVED_AT })

    await harness.advance(30_000)
    await harness.change({ revision: 3, savedRevision: 3 })
    act(() => harness.controls.manualSaveSucceeded())
    await harness.change({ revision: 4 })
    await harness.advance(MINUTE - 1)
    expect(harness.save).toHaveBeenCalledTimes(1)
    await harness.advance(1)
    expect(JSON.parse(harness.save.mock.calls[1][1]).composition.id).toBe('Revision 4')
  } finally { harness.close() }
})

it('drops an outdated asynchronous capture and retries the latest committed revision', async () => {
  vi.useFakeTimers()
  let release!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  const acquire = textOutput.acquireSceneText
  const capture = vi.spyOn(textOutput, 'acquireSceneText').mockImplementationOnce(async (...args) => {
    await waiting
    return acquire(...args)
  })
  const harness = await startBackups(false)
  try {
    await harness.advance(MINUTE)
    expect(capture).toHaveBeenCalledTimes(1)
    expect(harness.save).not.toHaveBeenCalled()
    await harness.change({ revision: 2 })
    await act(async () => { release() })
    expect(harness.save).not.toHaveBeenCalled()
    await harness.advance(5000)
    expect(harness.save).toHaveBeenCalledTimes(1)
    expect(JSON.parse(harness.save.mock.calls[0][1]).composition.id).toBe('Revision 2')
  } finally { harness.close() }
})

it('retains the due deadline when switching viewports within the same project', async () => {
  vi.useFakeTimers()
  const harness = await startBackups(false)
  try {
    await harness.advance(20_000)
    await harness.switchDocument(2)
    await harness.advance(20_000)
    await harness.switchDocument(3)
    await harness.advance(19_999)
    expect(harness.save).not.toHaveBeenCalled()
    await harness.advance(1)
    expect(harness.save).toHaveBeenCalledTimes(1)
    expect(JSON.parse(harness.save.mock.calls[0][1]).composition.id).toBe('Revision 3')
  } finally { harness.close() }
})

it('rearms an already-due backup when the previous viewport capture is still settling', async () => {
  vi.useFakeTimers()
  let release!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  const acquire = textOutput.acquireSceneText
  const capture = vi.spyOn(textOutput, 'acquireSceneText').mockImplementationOnce(async (...args) => {
    await waiting
    return acquire(...args)
  })
  const harness = await startBackups(false)
  try {
    await harness.advance(MINUTE)
    await harness.switchDocument(2)
    await harness.advance(0)
    expect(capture).toHaveBeenCalledTimes(1)
    await act(async () => { release() })
    await harness.advance(5000)
    expect(harness.save).toHaveBeenCalledTimes(1)
    expect(JSON.parse(harness.save.mock.calls[0][1]).composition.id).toBe('Revision 2')
  } finally { harness.close() }
})

it('keeps the minimum interval when a native backup completes during a viewport switch', async () => {
  vi.useFakeTimers()
  const harness = await startBackups(false)
  let finish!: (result: { savedAt: string }) => void
  const native = new Promise<{ savedAt: string }>(resolve => { finish = resolve })
  harness.save.mockImplementationOnce(() => native)
  try {
    await harness.advance(MINUTE)
    expect(harness.save).toHaveBeenCalledTimes(1)
    await harness.switchDocument(2)
    await harness.advance(0)
    await act(async () => { finish({ savedAt: SAVED_AT }) })
    await harness.advance(MINUTE - 1)
    expect(harness.save).toHaveBeenCalledTimes(1)
    await harness.advance(1)
    expect(harness.save).toHaveBeenCalledTimes(2)
    expect(JSON.parse(harness.save.mock.calls[1][1]).composition.id).toBe('Revision 2')
  } finally { harness.close() }
})
