'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useOutputOperation } from '@/components/export/hooks/useOutputOperation'
import { historyScenes, type HistoryState } from '@/lib/editor/history'
import { projectMedia } from './projectMedia'
import { acquireSceneText } from '@/lib/export/text'
import type { DesktopProjects, ProjectBackupPreferences, ProjectBackupStatus } from './desktopProjects'

interface BackupInput {
  api?: DesktopProjects
  projectKey?: string
  sessionId: string
  documentSignal: AbortSignal
  revision: number
  savedRevision: number | null
  canCapture(): boolean
  getRevision(): number
  getCommittedHistory(): HistoryState
  refreshTree(): Promise<void>
}

interface ProjectBackupClock {
  projectKey: string
  sessionId: string
  preferences: ProjectBackupPreferences
  dueAt: number
  resetGeneration: number
}

const IDLE = { state: 'idle' } as const
const BLOCKED_RETRY_MS = 5_000

/** HDRI is stored by content hash outside the portable scene's media table.
 * Keep references from inactive viewports and relevant Undo/Redo states, too. */
function environmentHashes(history: HistoryState): string[] {
  const hashes = new Set<string>()
  for (const scene of historyScenes(history)) {
    for (const model of [...scene.layers, ...(scene.projectModelScenes ?? [])]) {
      const hash = model.model3d?.renderEnvironment?.hdrHash
      if (hash) hashes.add(hash)
    }
  }
  return Array.from(hashes)
}

/** Keep one monotonic deadline per active folder project and its preferences.
 * Viewport document replacement cancels the capture and preserves the deadline.
 * Output leases and native IPC stay owned by their existing controllers. */
export function useProjectAutomaticBackups(input: BackupInput) {
  const { api, projectKey, sessionId, documentSignal } = input
  const latest = useRef(input)
  latest.current = input
  const [preferences, setPreferences] = useState<ProjectBackupPreferences>()
  const [status, setStatus] = useState<ProjectBackupStatus>(IDLE)
  const { run, cancel } = useOutputOperation(documentSignal)
  const lastBackup = useRef<{ document: AbortSignal; revision: number }>()
  const scheduleControl = useRef<{ check(): void; reset(): void }>()
  const deadline = useRef<ProjectBackupClock>()
  const inFlight = useRef(false)

  useEffect(() => {
    if (!api?.backupPreferences) return
    let current = true
    void api.backupPreferences().then(value => {
      if (current) setPreferences(value)
    }, (error: unknown) => {
      if (current) setStatus({ state: 'error', message: String(error) })
    })
    return () => { current = false }
  }, [api])

  useEffect(() => { setStatus(IDLE) }, [projectKey, documentSignal])

  useEffect(() => {
    if (!api?.latestAutomaticBackup || !projectKey) return
    let current = true
    void api.latestAutomaticBackup(projectKey).then(result => {
      if (current && !documentSignal.aborted && result) setStatus(previous => previous.state === 'idle' && !previous.lastSavedAt
        ? { state: 'saved', lastSavedAt: result.savedAt } : previous)
    }).catch(() => undefined)
    return () => { current = false }
  }, [api, projectKey, documentSignal])

  /** Persists a validated profile update. The new schedule starts when the
   * broker accepts it, including updates made before any project is opened. */
  const updatePreferences = useCallback(async (value: Partial<ProjectBackupPreferences>) => {
    if (!api?.setBackupPreferences) return false
    try {
      setPreferences(await api.setBackupPreferences(value))
      return true
    } catch (error) {
      setStatus(current => ({ ...current, state: 'error', message: String(error) }))
      return false
    }
  }, [api])

  useEffect(() => {
    setStatus(previous => previous.state === 'saving' ? { ...previous, state: 'idle' } : previous)
    if (!api?.saveAutomaticBackup || !projectKey || !preferences?.enabled) {
      deadline.current = undefined
      return
    }
    if (documentSignal.aborted) return
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const interval = preferences.intervalMinutes * 60_000
    const previous = deadline.current
    const clock = previous && previous.projectKey === projectKey && previous.sessionId === sessionId && previous.preferences === preferences
      ? previous : { projectKey, sessionId, preferences, dueAt: performance.now() + interval, resetGeneration: 0 }
    deadline.current = clock
    const current = () => active && !documentSignal.aborted && latest.current.documentSignal === documentSignal
      && latest.current.projectKey === projectKey && latest.current.sessionId === sessionId
    const needsBackup = (revision: number) => revision !== latest.current.savedRevision &&
      (lastBackup.current?.document !== documentSignal || lastBackup.current.revision !== revision)
    const schedule = (delay: number) => {
      if (current() && timer === undefined) timer = setTimeout(() => {
        timer = undefined
        void backup()
      }, delay)
    }
    const check = () => {
      if (needsBackup(latest.current.getRevision())) schedule(Math.max(0, clock.dueAt - performance.now()))
    }
    /** Capture an immutable committed revision immediately before acquiring a
     * portable archive. No draft, preview capture or playhead state is written. */
    async function backup() {
      if (!current() || !api || !projectKey) return
      const { canCapture, getRevision, getCommittedHistory, refreshTree } = latest.current
      const revision = getRevision()
      if (!needsBackup(revision)) return
      if (performance.now() < clock.dueAt) {
        check()
        return
      }
      if (inFlight.current || !canCapture()) {
        schedule(BLOCKED_RETRY_MS)
        return
      }
      const history = getCommittedHistory()
      inFlight.current = true
      const captureGeneration = clock.resetGeneration
      setStatus(previous => ({ ...previous, state: 'saving', message: undefined }))
      let stale = false
      try {
        await run(signal => acquireSceneText(history.present, 'editor-json', { session: { sessionId, history, ...projectMedia(api, projectKey) } }, { signal }),
          async (lease, context) => {
            if (!current() || !context.isCurrent() || !latest.current.canCapture() || getRevision() !== revision || !needsBackup(revision)) {
              stale = true
              return
            }
            const result = await api.saveAutomaticBackup(projectKey, lease.value.text, environmentHashes(history))
            // Native work is already committed even if the viewport changed
            // while the broker wrote it. Keep the same project's interval.
            if (result && deadline.current === clock && clock.resetGeneration === captureGeneration) {
              clock.dueAt = performance.now() + interval
            }
            if (!current() || !context.isCurrent() || !result) return
            lastBackup.current = { document: documentSignal, revision }
            setStatus({ state: result.warning ? 'error' : 'saved', lastSavedAt: result.savedAt, message: result.warning })
            void refreshTree().catch(() => undefined)
          }, message => {
            if (current()) setStatus(previous => ({ ...previous, state: 'error', message }))
          })
      } finally {
        inFlight.current = false
        if (current()) {
          setStatus(previous => previous.state === 'saving' ? { ...previous, state: 'idle' } : previous)
          if (clock.resetGeneration === captureGeneration) clock.dueAt = performance.now() + (stale ? BLOCKED_RETRY_MS : interval)
          check()
        }
      }
    }
    const dispose = () => {
      active = false
      clearTimeout(timer)
      cancel()
    }
    scheduleControl.current = { check, reset: () => {
      clock.resetGeneration++
      clock.dueAt = performance.now() + interval
      clearTimeout(timer)
      timer = undefined
      cancel()
      check()
    } }
    documentSignal.addEventListener('abort', dispose, { once: true })
    check()
    return () => {
      scheduleControl.current = undefined
      documentSignal.removeEventListener('abort', dispose)
      dispose()
    }
  }, [api, projectKey, preferences, documentSignal, sessionId, run, cancel])

  useEffect(() => { scheduleControl.current?.check() }, [input.revision, input.savedRevision])

  /** Reset only after a successful explicit save of the current project. */
  const manualSaveSucceeded = useCallback(() => scheduleControl.current?.reset(), [])

  return { preferences, status, updatePreferences, manualSaveSucceeded }
}
