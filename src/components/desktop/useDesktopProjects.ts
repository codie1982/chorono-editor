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
import { desktopHub, type HubExample } from './desktopHub'
import { useProjectAutomaticBackups } from './useProjectAutomaticBackups'
import { desktopExamples, type ExampleSelection } from './examples/desktopExamples'

type ProjectSettings = WelcomeProjectSettings & { custom: boolean; copy: boolean }

const recoveredConflict = 'This recovered draft has no known disk revision. Your edits are still open.'

/** Owns the association between one live editor document and its folder.
 * All scene reads use the normal portable loader. Disk operations serialize
 * committed source and never change the saved revision on a stale result. */
export function useDesktopProjects({ scene, documentSignal, getRevision, getHistory, getCommittedHistory, sessionId, recoveredId, load, adopt, canSwitch, canBackup, getPreviews,
  onTrashActive, onProjectReady, onAssetFolderChanged }: {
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
  onAssetFolderChanged?(operation: AssetFolderOperation): void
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
  const [diskConflict, setDiskConflict] = useState<string | null>(null)
  const locked = useRef(false)
  const active = useRef<DesktopProject | null>(null)
  const canSwitchNow = useRef(canSwitch)
  canSwitchNow.current = canSwitch
  const diskRevision = useRef<string | null>(null)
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
        // Recovery does not identify the disk version the draft was based on.
        // Opening the folder here registers its path without adopting its source.
        diskRevision.current = null
        setDiskConflict(recoveredConflict)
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

  /** Confirm replacement when the live editor has edits that could be lost. */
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

  /** Check revision again after asynchronous parsing. Report the exact editor
   * revision adopted before native activation can yield to further edits. */
  const read = async (text: string, name: string, expectedRevision: number, id: string, target?: ProjectOpenTarget, beforeAdopt?: () => void) => {
    let failure: Error | undefined
    let adoptedRevision: number | undefined
    const loaded = await load(new File([text], name, { type: 'application/json' }),
      parsed => {
        if (expectedRevision !== getRevision() || !canSwitchNow.current()) throw new Error('The workspace changed while opening. Open the project again when ready.')
        beforeAdopt?.()
        adopt(parsed, id, target)
        adoptedRevision = getRevision()
      }, error => { failure = error })
    if (failure) throw failure
    return loaded ? adoptedRevision : undefined
  }

  /** The native target becomes active after adoption. Picker cancellation and
   * refreshing recents after a successful operation do not count as failures. */
  const open = async (loadTarget: () => Promise<OpenedDesktopProject | null>, expectedRevision: number,
    action: 'created' | 'opened' = 'opened', target?: ProjectOpenTarget) => {
    if (!api) return
    let adoptedRevision: number | undefined
    try {
      const opened = await loadTarget()
      if (!opened || documentSignal.aborted || !canSwitch()) return
      if (expectedRevision !== getRevision()) { await refreshRecent(); throw new Error('The workspace changed while the project was opening. Open it again from Recent Projects.') }
      adoptedRevision = await read(opened.scene, opened.project.name + '.chorono.json', expectedRevision, opened.project.id, target)
      if (adoptedRevision === undefined) return
      await api.activate(opened.project.key)
      active.current = opened.project
      diskRevision.current = opened.diskRevision
      setDiskConflict(null)
      setProject(opened.project)
      setSavedRevision(adoptedRevision)
      setLocation('')
      onProjectReady(!target?.sceneId, target)
    } catch (failure) {
      if (action === 'opened' && (!documentSignal.aborted || adoptedRevision !== undefined)
        && !(failure instanceof Error && failure.name === 'AbortError')) {
        editorAnalytics.projectFailed('open', 'folder', 'open_error')
      }
      throw failure
    }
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
        await open(() => api.create({ name, custom, scene: JSON.stringify(initial) }), revision, 'created')
        return
      }
      const previews = getPreviews()
      await operation.run(signal => acquireSceneText(scene, 'editor-json', { session: { sessionId, history: getHistory() } }, { signal }),
        async (lease, context) => {
          const created = await api.create({ name, custom, scene: lease.value.text, preserveComposition: true, previews })
          if (!context.isCurrent()) return
          await open(async () => created, revision, 'created')
        }, message => { setError(message); toast.error('Could not create project copy', { detail: message }) })
    })
  }

  /** Keep the authoritative disk token separate from the local editor revision.
   * A conflict leaves both the token and the draft available for recovery. */
  const save = async (checkpoint = false): Promise<boolean> => {
    if (!api || !project || !canSwitch()) return false
    const expectedDiskRevision = diskRevision.current
    if (!expectedDiskRevision) {
      editorAnalytics.projectFailed('save', 'folder', 'disk_conflict')
      setDiskConflict(recoveredConflict)
      return false
    }
    const revision = getRevision()
    let saved = false
    await run(async () => {
      const previews = getPreviews()
      await operation.run(signal => acquireSceneText(scene, 'editor-json', { session: { sessionId, history: getHistory() } }, { signal }),
        async (lease, context) => {
          const result = await api.save(project.key, lease.value.text, expectedDiskRevision, checkpoint, previews)
          if (active.current?.key !== project.key || diskRevision.current !== expectedDiskRevision) return
          if (!result.ok) {
            if (!context.isCurrent()) return
            editorAnalytics.projectFailed('save', 'folder', result.code === 'REVISION_CONFLICT' ? 'disk_conflict' : 'project_busy')
            if (result.code === 'REVISION_CONFLICT') {
              setDiskConflict('The project changed on disk. Your edits are still open.')
            } else {
              const message = 'Another editor is saving this project. Try again after it finishes.'
              setError(message)
              toast.error('Could not save project', { detail: message })
            }
            return
          }
          diskRevision.current = result.diskRevision
          if (!context.isCurrent()) return
          saved = true
          setDiskConflict(null)
          setSavedRevision(revision)
          backups.manualSaveSucceeded()
          editorAnalytics.project('saved', 'folder')
          await refreshTree()
          const failedOutputs = [result.mirrorsSaved === false && 'scene files', result.checkpointSaved === false && 'project version'].filter(Boolean)
          if (failedOutputs.length) toast.warning('Project source saved', { detail: `Update failed for ${failedOutputs.join(' and ')}.` })
          else toast.success(checkpoint ? 'Project version saved' : 'Project saved', { detail: project.folder })
        }, message => {
          if (!saved) editorAnalytics.projectFailed('save', 'folder', 'write_error')
          setError(message)
          toast.error('Could not save project', { detail: message })
        })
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
      if (await read(text, file.name, revision, project.id, undefined, ensureCurrent) !== undefined) {
        setSavedRevision(null)
        onProjectReady(false)
        toast.success(`Project ${kind} opened`)
      }
    })
  }

  const clear = () => {
    active.current = null
    diskRevision.current = null
    setDiskConflict(null)
    setProject(null)
    setSavedRevision(null)
    void api?.activate(null).catch(failure => setError((failure as Error).message))
  }

  /** Open either a private library copy or a public example through the
   * existing scene replacement guard and portable project loader. */
  const openExampleScene = async (
    target: ExampleSelection,
    loadExample: () => Promise<{ title: string; json: string }>,
  ): Promise<boolean> => {
    if (locked.current || !canSwitchNow.current()) {
      toast.warning('Finish the current project operation before opening an example.')
      return false
    }
    if (!allowReplacement()) return false
    const revision = getRevision()
    let opened = false
    await run(async () => {
      const { title, json } = await loadExample()
      const ensureCurrent = () => {
        if (documentSignal.aborted || revision !== getRevision() || !canSwitchNow.current())
          throw new Error('The workspace changed while opening the example.')
      }
      ensureCurrent()
      const filename = target.slug + '-' + target.variant + '.chorono.json'
      if (await read(json, filename, revision, crypto.randomUUID(), undefined, ensureCurrent) === undefined) return
      clear()
      onProjectReady(false)
      toast.success(`Opened ${title}`)
      opened = true
    })
    return opened
  }

  const openHubExample = async (target: HubExample): Promise<boolean> => {
    const hub = desktopHub()
    return hub ? openExampleScene(target, () => hub.loadExample(target)) : false
  }
  const openExample = async (target: ExampleSelection): Promise<boolean> => {
    const examples = desktopExamples()
    return examples ? openExampleScene(target, () => examples.load(target)) : false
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
        diskRevision.current = null
        setDiskConflict(null)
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
    project, recent, defaultFolder, location, tree, error, busy, diskConflict, dirty: savedRevision !== getRevision(),
    backupPreferences: backups.preferences, backupStatus: backups.status, setBackupPreferences: backups.updatePreferences,
    allowReplacement, create, save, restore, clear, openHubExample, openExample,
    renameTarget, rename, duplicate, trash,
    requestRename: (project: DesktopProject) => { if (!locked.current && canSwitch()) setRenameTarget(project) },
    closeRename: () => setRenameTarget(undefined),
    revealProject: (key: string) => { if (api) void run(() => api.revealProject(key)) },
    openFolder: () => {
      const revision = getRevision()
      if (api && allowReplacement()) void run(() => open(() => api.open(), revision))
    },
    openRecent: (key: string, target?: ProjectOpenTarget) => {
      const revision = getRevision()
      if (api && allowReplacement()) void run(() => open(() => api.openRecent(key), revision, 'opened', target))
    },
    reload: () => {
      const revision = getRevision()
      if (api && project && allowReplacement()) void run(() => open(() => api.openRecent(project.key), revision))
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
      ? run(async () => {
        await api.changeAssetFolder(project.key, operation)
        if (!documentSignal.aborted && active.current?.key === project.key) onAssetFolderChanged?.(operation)
        await refreshTree()
      })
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
