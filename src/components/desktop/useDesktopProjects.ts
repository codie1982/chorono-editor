'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { FolderBase } from '@/lib/editor/persistence/recovery/FolderBase'
import { recoveryTarget, verifyRecoveredProject, unknownBase as recoveredConflict, diskChanged } from './recoveredProject'
import { useOutputOperation } from '@/components/export/hooks/useOutputOperation'
import { projectMedia } from './projectMedia'
import { acquireSceneText } from '@/lib/export/text'
import { prepareDocument, prepareProject, projectTarget, type DocumentKind, type DocumentRef } from './projectDocuments'
import { type WelcomeProjectSettings } from '@/lib/editor/welcomeProject'
import { pushHistory, type HistoryState } from '@/lib/editor/history'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { toast } from '@/lib/toast/toast'
import { editorAnalytics } from '@/lib/editor/analytics'
import type { ChronoScene } from '@/lib/types'
import { desktopProjects, type AssetFolderOperation, type DesktopProject, type LoadProjectScene, type OpenedDesktopProject, type ProjectFile, type ProjectOpenTarget, type ViewportPreviews } from './desktopProjects'
import { desktopHub, type HubExample } from './desktopHub'
import { useProjectAutomaticBackups } from './useProjectAutomaticBackups'
import { desktopExamples, type ExampleSelection } from './examples/desktopExamples'

type ProjectSettings = WelcomeProjectSettings & { custom: boolean; copy: boolean; mode: DocumentKind }

/** Owns the association between one live editor document and its folder.
 * All scene reads use the normal portable loader. Disk operations serialize
 * committed source and never change the saved revision on a stale result. */
export function useDesktopProjects({ scene, documentSignal, getRevision, getHistory, getCommittedHistory, getStart, sessionId, recoveredId, recoveredBase, adoptIdentity, bindFolder, load, adopt, canSwitch, canBackup, getPreviews,
  onReleaseActive, canRelease, onProjectReady, onAssetFolderChanged }: {
  scene: ChronoScene
  documentSignal: AbortSignal
  getRevision(): number
  getStart?(): DocumentRef | undefined
  getHistory(): HistoryState
  getCommittedHistory(): HistoryState
  sessionId: string
  recoveredId?: string
  recoveredBase?: FolderBase
  adoptIdentity(id: string): void
  bindFolder(project: DesktopProject | null, diskRevision: string, revision: number): void
  load: LoadProjectScene
  adopt(scene: ChronoScene, id?: string, target?: ProjectOpenTarget): void
  canSwitch(): boolean
  canBackup?(): boolean
  getPreviews(): ViewportPreviews
  onReleaseActive(): void
  canRelease(): boolean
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
  const [conflictTarget, setConflictTarget] = useState<DesktopProject>()
  const diskProject = project ?? conflictTarget
  const locked = useRef(false)
  const active = useRef<DesktopProject | null>(null)
  const canSwitchNow = useRef(canSwitch)
  canSwitchNow.current = canSwitch
  const canReleaseNow = useRef(canRelease)
  canReleaseNow.current = canRelease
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
    const initial = getRevision()
    refreshRecent().then(async cards => {
      if (!recoveredId || !valid || locked.current || active.current || documentSignal.aborted) return
      const { target, conflict } = recoveryTarget(cards, recoveredId, recoveredBase)
      if (!target) { if (conflict) setDiskConflict(conflict); return }
      locked.current = true
      setBusy(true)
      try {
        const stamp = await api.compareSource(target.key)
        if (!valid || documentSignal.aborted) return
        if (stamp.id !== recoveredId) throw new Error('The original project has been replaced.')
        if (!recoveredBase || stamp.diskRevision !== recoveredBase.diskRevision) {
          setConflictTarget(target)
          setDiskConflict(recoveredBase ? diskChanged : recoveredConflict)
          return
        }
        const opened = await api.openRecent(target.key)
        if (!valid || documentSignal.aborted) return
        const match = verifyRecoveredProject(target, opened, recoveredBase, initial, getRevision())
        if (!match.token) {
          if (match.activate) setConflictTarget(target)
          setDiskConflict(match.conflict)
          return
        }
        await api.activate(opened.project.key)
        if (!valid || documentSignal.aborted) { await api.activate(null); return }
        active.current = opened.project
        setProject(opened.project)
        diskRevision.current = match.token
        setSavedRevision(getRevision() === initial ? match.saved : null)
        if (opened.mirrorsSaved === false) toast.warning('Project open. Scene copies need attention. Check the folder before replacing them.')
      } catch (failure) {
        if (valid && !documentSignal.aborted) {
          const detail = (failure as Error).message
          setDiskConflict(/ENOENT|no longer in Recent/.test(detail)
            ? 'The original project file is missing. Save the recovered draft in a new folder.'
            : 'Cannot read the original project. Check access or save the recovered draft in a new folder.')
          setError(detail)
        }
      } finally {
        locked.current = false
        if (valid) setBusy(false)
      }
    }).catch(failure => { if (valid) setError((failure as Error).message) })
    return () => { valid = false }
  }, [api, recoveredId, recoveredBase, refreshRecent, getRevision])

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
    const dirty = active.current || savedRevision !== null ? savedRevision !== getRevision() : recoveredId || getRevision() > 0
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
      target = projectTarget(JSON.parse(opened.scene), target)
      adoptedRevision = await read(opened.scene, opened.project.name + '.chorono.json', expectedRevision, opened.project.id, target)
      if (adoptedRevision === undefined) return
      await api.activate(opened.project.key)
      active.current = opened.project
      diskRevision.current = opened.diskRevision
      setDiskConflict(null)
      setProject(opened.project)
      setConflictTarget(undefined)
      if (opened.mirrorsSaved === false) toast.warning('Project open. Scene copies need attention. Check the folder before replacing them.')
      bindFolder(opened.project, opened.diskRevision, adoptedRevision)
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
        const initial = await prepareProject({ ...settings, name: name.trim() || 'Untitled Project' }, settings.mode, documentSignal)
        if (documentSignal.aborted || revision !== getRevision() || !canSwitchNow.current()) return
        await open(() => api.create({ name, custom, scene: initial.json }), revision, 'created', initial.target)
        return
      }
      const previews = getPreviews()
      const copyKey = await api.beginMediaCopy?.()
      try {
        const writers = projectMedia(api, undefined, copyKey)
        await operation.run(signal => acquireSceneText(scene, 'editor-json', { session: { sessionId, history: getHistory(), start: getStart?.(), ...writers } }, { signal }),
          async (lease, context) => {
            if (!context.isCurrent() || revision !== getRevision()) return
            const created = await api.create({ name, custom, copyKey, scene: lease.value.text, preserveComposition: true, previews })
            if (!context.isCurrent()) return
            await open(async () => created, revision, 'created')
          }, message => { setError(message); toast.error('Could not create project copy', { detail: message }) })
      } finally { if (copyKey) await api.endMediaCopy?.(copyKey) }
    })
  }

  /** Keep the authoritative disk token separate from the local editor revision.
   * A conflict leaves both the token and the draft available for recovery. */
  const save = async (checkpoint = false, closing = false): Promise<boolean> => {
    if (!api || !project || !(closing ? canReleaseNow.current() : canSwitch())) return false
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
      await operation.run(signal => acquireSceneText(scene, 'editor-json', { session: { sessionId, history: getHistory(), start: getStart?.(), ...projectMedia(api, project.key) } }, { signal }),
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
          bindFolder(project, result.diskRevision, revision)
          setSavedRevision(revision)
          backups.manualSaveSucceeded()
          editorAnalytics.project('saved', 'folder')
          await refreshTree()
          const failedOutputs = [result.durable === false && 'folder synchronization', result.mirrorsSaved === false && 'scene files', result.checkpointSaved === false && 'project version'].filter(Boolean)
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

  /** Stage a frozen image command against the current history. Only publish
   * it to the live editor after the native compare-and-save succeeds. A new
   * loose document uses an explicit picker and never overwrites its input. */
  const saveImage = async (command: EditorCommand, assetId: string, name: string, isCurrent: () => boolean, publish: () => void) => {
    if (!api || locked.current || !isCurrent()) return false
    const revision = getRevision(), token = diskRevision.current
    const live = () => !documentSignal.aborted && getRevision() === revision &&
      active.current?.key === project?.key && isCurrent()
    let saved = false
    await run(async () => {
      if (diskConflict || (project && !token)) throw new Error(recoveredConflict)
      if (!project && !await api.chooseDestination()) return
      if (!live()) return
      const history = getHistory()
      const staged = pushHistory(history, command.execute(history.present))
      const copyKey = project ? undefined : await api.beginMediaCopy?.()
      try {
        const output = await acquireSceneText(staged.present, 'editor-json', {
          session: { history: staged, sessionId, ...projectMedia(api, project?.key, copyKey), start: { kind: 'image', id: assetId } },
        }, { signal: documentSignal })
        try {
          if (!live()) return
          if (project && token) {
            const result = await api.save(project.key, output.value.text, token, false, getPreviews())
            if (!result.ok) {
              if (result.code === 'REVISION_CONFLICT') setDiskConflict('The project changed on disk. Your image remains open.')
              throw new Error('Could not save the image. Check the folder and project revision.')
            }
            if (!live()) return
            diskRevision.current = result.diskRevision
            if (result.durable === false) toast.warning('Image written. Folder synchronization could not be confirmed.')
            else if (result.mirrorsSaved === false) toast.warning('Project saved. Some derived files could not be updated.')
          } else {
            const created = await api.create({ name, copyKey, scene: output.value.text, custom: true, preserveComposition: true })
            if (!live()) return
            await api.activate(created.project.key)
            if (!live()) return
            adoptIdentity(created.project.id)
            active.current = created.project
            diskRevision.current = created.diskRevision
            setProject(created.project)
            void refreshRecent().catch(error => setError(error.message))
          }
          publish()
          if (active.current && diskRevision.current) bindFolder(active.current, diskRevision.current, getRevision())
          saved = true
          setDiskConflict(null)
          setSavedRevision(getRevision())
          backups.manualSaveSucceeded()
          void refreshTree().catch(error => setError(error.message))
        } finally { output.release() }
      } finally { if (copyKey) await api.endMediaCopy?.(copyKey) }
    })
    return saved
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

  /** Clear the folder binding without removing the project or its recent entry.
   * A closed project gets a fresh, clean workspace. Loose imports keep theirs. */
  const forget = (reset: boolean) => {
    bindFolder(null, '', getRevision())
    active.current = null
    diskRevision.current = null
    setDiskConflict(null)
    setConflictTarget(undefined)
    setProject(null)
    setTree([])
    setLocation('')
    setRenameTarget(undefined)
    if (reset) onReleaseActive()
    setSavedRevision(reset ? getRevision() : null)
  }

  const clear = () => {
    forget(false)
    void api?.activate(null).catch(failure => setError((failure as Error).message))
  }

  /** The native folder belongs to one live revision. If a command races the
   * IPC call, restore its binding and leave the new work open. */
  const release = async (revision: number) => {
    const current = () => !documentSignal.aborted && active.current === project &&
      revision === getRevision() && canReleaseNow.current()
    if (!api || !project || locked.current || !current()) return false
    return run(async () => {
      await api.activate(null)
      if (!current()) {
        if (active.current === project) await api.activate(project.key)
        throw new Error('The workspace changed. Review the project before closing it.')
      }
      forget(true)
    })
  }

  /** Open either a private library copy or a public example through the
   * existing scene replacement guard and portable project loader. */
  const openExampleScene = async (
    target: ExampleSelection,
    loadExample: () => Promise<{ title: string; json: string } | null>,
  ): Promise<boolean> => {
    if (locked.current || !canSwitchNow.current()) {
      toast.warning('Finish the current project operation before opening an example.')
      return false
    }
    if (!allowReplacement()) return false
    const revision = getRevision()
    let opened = false
    await run(async () => {
      const source = await loadExample()
      if (!source) return
      const { title, json } = source
      const ensureCurrent = () => {
        if (documentSignal.aborted || revision !== getRevision() || !canSwitchNow.current())
          throw new Error('The workspace changed while opening the example.')
      }
      ensureCurrent()
      const filename = target.slug + '-' + target.variant + '.chorono.json'
      const prepared = await prepareDocument(new File([json], filename), documentSignal)
      ensureCurrent()
      if (await read(prepared.json, filename, revision, crypto.randomUUID(), prepared.target, ensureCurrent) === undefined) return
      clear()
      onProjectReady(!prepared.target.sceneId, prepared.target)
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
        forget(true)
      }
      await refreshRecent()
      toast.success('Project moved to Trash')
    })
  }

  function openDocument(file: File, expected?: DocumentKind) {
      if (!allowReplacement()) return
      const revision = getRevision()
      void run(async () => {
        const prepared = await prepareDocument(file, documentSignal, expected)
        if (documentSignal.aborted || revision !== getRevision()) return
        if (await read(prepared.json, file.name, revision, crypto.randomUUID(), prepared.target) === undefined) return
        clear()
        onProjectReady(!prepared.target.sceneId, prepared.target)
        toast.success('Loaded scene from ' + file.name)
      })
    }

  /** Read the original bytes through the authorized broker before replacing
   * a document. The subsequent open uses its own lock and revision guard. */
  const openProjectFile = async (file: ProjectFile) => {
    if (!api || !project || locked.current) return
    const revision = getRevision()
    try {
      const bytes = await api.readAsset(project.key, file.path)
      if (active.current?.key !== project.key || documentSignal.aborted || revision !== getRevision()) return
      openDocument(new File([new Uint8Array(bytes)], file.name))
    } catch (failure) { setError((failure as Error).message) }
  }

  return {
    project, recent, defaultFolder, location, tree, error, busy, diskConflict, dirty: savedRevision !== getRevision(),
    backupPreferences: backups.preferences, backupStatus: backups.status, setBackupPreferences: backups.updatePreferences,
    allowReplacement, create, save, saveImage, restore, clear, release, openHubExample, openExample,
    openDocument, openProjectFile,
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
    canCompare: !!diskProject,
    compare: () => {
      if (!api || !diskProject) return
      const revision = getRevision()
      void run(async () => {
        const disk = await api.compareSource(diskProject.key)
        if (documentSignal.aborted || getRevision() !== revision || disk.id !== diskProject.id)
          throw new Error('The workspace changed. Compare again.')
        window.alert([
          'Compare project versions',
          'Draft · ' + scene.composition.id + ' · ' + scene.layers.length + ' layers · ' + scene.assets.length + ' assets · ' + scene.timelines.length + ' timelines',
          'Disk · ' + disk.title + ' · ' + disk.layers + ' layers · ' + disk.assets + ' assets · ' + disk.timelines + ' timelines',
          'These counts may match even when values differ. No changes were made.',
        ].join('\n\n'))
      })
    },
    reload: () => {
      const revision = getRevision()
      if (api && diskProject && allowReplacement()) void run(() => open(async () => {
        const result = await api.openRecent(diskProject.key)
        if (result.project.key !== diskProject.key || result.project.id !== diskProject.id)
          throw new Error('The project folder changed. Choose the correct project manually.')
        return result
      }, revision))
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
