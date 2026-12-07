'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useOutputOperation } from '@/components/export/hooks/useOutputOperation'
import { acquireSceneText } from '@/lib/export/text'
import { createWelcomeProject, type WelcomeProjectSettings } from '@/lib/editor/welcomeProject'
import type { HistoryState } from '@/lib/editor/history'
import { toast } from '@/lib/toast/toast'
import { editorAnalytics } from '@/lib/editor/analytics'
import type { ChronoScene } from '@/lib/types'
import { desktopProjects, type AssetFolderOperation, type DesktopProject, type LoadProjectScene, type OpenedDesktopProject, type ProjectFile, type ProjectOpenTarget, type ViewportPreviews } from './desktopProjects'
import { useProjectAutomaticBackups } from './useProjectAutomaticBackups'

type ProjectSettings = WelcomeProjectSettings & { custom: boolean; copy: boolean }

/** Owns the association between one live editor document and its folder.
 * All scene reads use the normal portable loader. Disk operations serialize
 * committed source and never change the saved revision on a stale result. */
export function useDesktopProjects({ scene, documentSignal, getRevision, getHistory, getCommittedHistory, sessionId, recoveredId, load, adopt, canSwitch, canBackup, getPreviews, onTrashActive, onProjectReady }: {
  scene: ChronoScene
  documentSignal: AbortSignal
  getRevision(): number
  getHistory(): HistoryState
  getCommittedHistory(): HistoryState
  sessionId: string
  recoveredId?: string
  load: LoadProjectScene
  adopt(scene: ChronoScene, id?: string, target?: ProjectOpenTarget): void
  canSwitch(): boolean
  canBackup?(): boolean
  getPreviews(): ViewportPreviews
  onTrashActive(): void
  onProjectReady(showGallery: boolean, target?: ProjectOpenTarget): void
}) {
  const api = desktopProjects()
  const operation = useOutputOperation(documentSignal)
  const [project, setProject] = useState<DesktopProject | null>(null)
  const [recent, setRecent] = useState<DesktopProject[]>([])
  const [defaultFolder, setDefaultFolder] = useState('')
  const [location, setLocation] = useState('')
  const [tree, setTree] = useState<ProjectFile[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [savedRevision, setSavedRevision] = useState<number | null>(null)
  const locked = useRef(false)
  const active = useRef<DesktopProject | null>(null)
  const canSwitchNow = useRef(canSwitch)
  canSwitchNow.current = canSwitch
  const [renameTarget, setRenameTarget] = useState<DesktopProject>()

  const refreshRecent = useCallback(async () => {
    if (!api) return []
    const result = await api.list()
    setRecent(result.projects)
    setDefaultFolder(result.defaultFolder)
    return result.projects
  }, [api])

  useEffect(() => {
    if (!api) return
    let valid = true
    refreshRecent().then(async cards => {
      const matches = cards.filter(card => card.available && card.id === recoveredId)
      if (matches.length !== 1 || !valid || locked.current || active.current) return
      locked.current = true
      setBusy(true)
      try {
        const opened = await api.openRecent(matches[0].key)
        if (!valid) return
        await api.activate(opened.project.key)
        if (!valid) return
        active.current = opened.project
        setProject(opened.project)
        // Recovered edits may be newer than the copy currently on disk.
        setSavedRevision(null)
      } finally {
        locked.current = false
        if (valid) setBusy(false)
      }
    }).catch(failure => { if (valid) setError((failure as Error).message) })
    return () => { valid = false }
  }, [api, recoveredId, refreshRecent])

  const refreshTree = useCallback(async () => {
    const current = active.current
    const files = api && current ? await api.tree(current.key) : []
    if (current === active.current) setTree(files)
  }, [api])

  const backups = useProjectAutomaticBackups({ api, projectKey: project?.key, sessionId, documentSignal, savedRevision, revision: getRevision(),
    canCapture: () => active.current?.key === project?.key && !locked.current && canSwitchNow.current() && (canBackup?.() ?? true),
    getRevision, getCommittedHistory, refreshTree })

  useEffect(() => {
    if (!api || !project) { setTree([]); return }
    const refresh = () => void refreshTree().catch(failure => setError((failure as Error).message))
    refresh()
    return api.onFilesChanged(message => {
      if (message) toast.warning('Could not use the project output folder', { detail: message })
      refresh()
    })
  }, [api, project, refreshTree])

  /** Replacing the live workspace is explicit whenever disk state is older. */
  const allowReplacement = () => {
    if (locked.current || !canSwitch()) return false
    const dirty = active.current ? savedRevision !== getRevision() : recoveredId || getRevision() > 0
    return !dirty || window.confirm('Replace the current workspace? Save a copy first if you want to keep your changes.')
  }

  /** Present native command errors in the project center and editor. */
  const run = async (work: () => Promise<void>) => {
    if (!api || locked.current) return false
    locked.current = true
    setBusy(true)
    setError('')
    try { await work(); return true }
    catch (failure) {
      const message = (failure as Error).message
      setError(message)
      toast.error('Project operation failed', { detail: message })
      return false
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const read = async (text: string, name: string, id?: string, target?: ProjectOpenTarget, beforeAdopt?: () => void) => {
    let failure: Error | undefined
    const loaded = await load(new File([text], name, { type: 'application/json' }),
      parsed => { beforeAdopt?.(); adopt(parsed, id, target) }, error => { failure = error })
    if (failure) throw failure
    return loaded
  }

  /** The native target becomes active only after successful scene adoption. */
  const open = async (opened: OpenedDesktopProject | null, expectedRevision = getRevision(), action: 'created' | 'opened' = 'opened', target?: ProjectOpenTarget) => {
    if (!api || !opened || documentSignal.aborted || !canSwitch()) return
    if (expectedRevision !== getRevision()) { await refreshRecent(); throw new Error('The workspace changed while the project was opening. Open it again from Recent Projects.') }
    if (!await read(opened.scene, opened.project.name + '.chorono.json', opened.project.id, target)) return
    await api.activate(opened.project.key)
    active.current = opened.project
    setProject(opened.project)
    setSavedRevision(getRevision())
    setLocation('')
    onProjectReady(!target?.sceneId, target)
    editorAnalytics.project(action, 'folder')
    await refreshRecent()
  }

  const create = (settings: ProjectSettings) => {
    if (!api || (!settings.copy && !allowReplacement()) || !canSwitch()) return
    void run(async () => {
      const { name, custom } = settings
      const revision = getRevision()
      if (!settings.copy) {
        // The scene factory needs a name before the desktop store names the folder and first scene.
        const initial = createWelcomeProject({ ...settings, name: name.trim() || 'Untitled Project' })
        await open(await api.create({ name, custom, scene: JSON.stringify(initial) }), revision, 'created')
        return
      }
      const previews = getPreviews()
      await operation.run(signal => acquireSceneText(scene, 'editor-json', { session: { sessionId, history: getHistory() } }, { signal }),
        async (lease, context) => {
          const created = await api.create({ name, custom, scene: lease.value.text, preserveComposition: true, previews })
          if (!context.isCurrent()) return
          await open(created, revision, 'created')
        }, message => { setError(message); toast.error('Could not create project copy', { detail: message }) })
    })
  }

  /** Save committed source. Return false when the operation failed, was
   * superseded, or the project became dirty again during the native write. */
  const save = async (checkpoint = false) => {
    if (!api || !project || !canSwitch()) return false
    const revision = getRevision()
    let saved = false
    await run(async () => {
      const previews = getPreviews()
      await operation.run(signal => acquireSceneText(scene, 'editor-json', { session: { sessionId, history: getHistory() } }, { signal }),
        async (lease, context) => {
          await api.save(project.key, lease.value.text, checkpoint, previews)
          if (!context.isCurrent()) return
          setSavedRevision(revision)
          saved = true
          backups.manualSaveSucceeded()
          editorAnalytics.project('saved', 'folder')
          await refreshTree()
          toast.success(checkpoint ? 'Project version saved' : 'Project saved', { detail: project.folder })
        }, message => { setError(message); toast.error('Could not save project', { detail: message }) })
    })
    return saved && getRevision() === revision && active.current?.key === project.key
  }

  /** Adopt a portable snapshot only if the workspace remains unchanged until
   * validation finishes. Opening a snapshot keeps normal Save Project explicit. */
  const restore = (file: ProjectFile) => {
    if (!api || !project || locked.current || !canSwitch()) return
    const kind = file.path.startsWith('versions/automatic/') ? 'automatic backup' : 'version'
    if (!window.confirm(`Replace the current workspace with this ${kind}? Its disk file will change only when you select Save Project.`)) return
    const revision = getRevision()
    const ensureCurrent = () => {
      if (documentSignal.aborted || active.current?.key !== project.key || !canSwitchNow.current() || getRevision() !== revision) {
        throw new Error('The workspace changed while opening the snapshot. Open it again from the project tree.')
      }
    }
    void run(async () => {
      const text = await api.readVersion(project.key, file.path)
      ensureCurrent()
      if (await read(text, file.name, project.id, undefined, ensureCurrent)) {
        setSavedRevision(null)
        onProjectReady(false)
        toast.success(`Project ${kind} opened`)
      }
    })
  }

  const clear = () => {
    active.current = null
    setProject(null)
    setSavedRevision(null)
    void api?.activate(null).catch(failure => setError((failure as Error).message))
  }

  /** Project management changes the broker-owned folder registration without
   * replacing the scene except after confirmed removal of the active project. */
  const rename = (value: string) => {
    const name = value.trim()
    if (!name || name.length > 80 || /[\x00-\x1f\x7f]/.test(name)) return 'Enter a valid project name.'
    if (!api || !renameTarget || !canSwitch() || locked.current) return 'Finish the current project operation first.'
    void run(async () => {
      const updated = await api.rename(renameTarget.key, name)
      if (active.current?.key === updated.key) { active.current = updated; setProject(updated) }
      await refreshRecent()
    })
  }
  const duplicate = (key: string) => {
    if (api && canSwitch()) void run(async () => {
      const copied = await api.duplicate(key)
      await refreshRecent()
      toast.success('Saved project duplicated', { detail: copied.folder })
    })
  }
  const trash = (key: string) => {
    if (api && canSwitch()) void run(async () => {
      if (!await api.trash(key)) return
      if (active.current?.key === key) {
        active.current = null
        setProject(null)
        setTree([])
        setSavedRevision(null)
        onTrashActive()
      }
      await refreshRecent()
      toast.success('Project moved to Trash')
    })
  }

  return {
    project, recent, defaultFolder, location, tree, error, busy, dirty: savedRevision !== getRevision(),
    backupPreferences: backups.preferences, backupStatus: backups.status, setBackupPreferences: backups.updatePreferences,
    allowReplacement, create, save, restore, clear,
    renameTarget, rename, duplicate, trash,
    requestRename: (project: DesktopProject) => { if (!locked.current && canSwitch()) setRenameTarget(project) },
    closeRename: () => setRenameTarget(undefined),
    revealProject: (key: string) => { if (api) void run(() => api.revealProject(key)) },
    openFolder: () => {
      const revision = getRevision()
      if (api && allowReplacement()) void run(async () => open(await api.open(), revision))
    },
    openRecent: (key: string, target?: ProjectOpenTarget) => {
      const revision = getRevision()
      if (api && allowReplacement()) void run(async () => open(await api.openRecent(key), revision, 'opened', target))
    },
    removeRecent: (key: string) => {
      if (api) void run(async () => { await api.removeRecent(key); await refreshRecent() })
    },
    chooseDestination: () => { if (api) void run(async () => { const folder = await api.chooseDestination(); if (folder) setLocation(folder) }) },
    chooseDefaultFolder: () => { if (api) void run(async () => { await api.chooseDefaultFolder(); await refreshRecent() }) },
    resetDefaultFolder: () => { if (api) void run(async () => { await api.resetDefaultFolder(); await refreshRecent() }) },
    useDefault: () => setLocation(''),
    refreshTree: () => void run(refreshTree),
    changeAssetFolder: (operation: AssetFolderOperation) => api && project && canSwitch()
      ? run(async () => { await api.changeAssetFolder(project.key, operation); await refreshTree() })
      : Promise.resolve(false),
    importAssetFiles: (destination: string, files: File[]) => api && project && canSwitch()
      ? run(async () => { await api.importAssetFiles(project.key, destination, files); await refreshTree() })
      : Promise.resolve(false),
    reveal: (path: string) => { if (api && project) void run(() => api.reveal(project.key, path)) },
    importAsset: (file: ProjectFile, onImport: (file: File) => unknown) => {
      if (api && project && canSwitch()) void run(async () => {
        const data = await api.readAsset(project.key, file.path)
        if (!documentSignal.aborted && canSwitch()) await onImport(new File([new Uint8Array(data)], file.name))
      })
    },
  }
}

export type DesktopProjectController = ReturnType<typeof useDesktopProjects>
