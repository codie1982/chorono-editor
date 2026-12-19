'use client'

import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { ModelRenderResultDialog } from '@/components/detail/model3d/ModelRenderResultDialog'

import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import type { Asset, ChronoScene } from '@/lib/types'
import { supportsProjectModelAsset, type ProjectModelAssetGroup } from '@/lib/model3d/source/projectModelScenes'
import { canDragProjectAsset, canPlaceProjectMedia, getProjectEntryDrag, hasProjectEntryDrag, startProjectAssetDrag } from './projectAssetDrag'
import { isTextureAsset } from '../panels/assets/textureAssetDrag'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import ContextMenu, { useContextMenu, type MenuItem } from '@/components/ui/ContextMenu'
import { contextMenuAnchor, isContextKey, projectAction, projectMenuItems } from './projectMenus'
import { filterProjectTree, projectTreeIcon, projectTreeRows, type ProjectTreeRow } from './projectTreeRows'
import type { useProject2DScenes } from './useProject2DScenes'
import { HubAssetPicker } from './HubAssetPicker'
import { ProjectDependencies, type DependencyRequest } from './ProjectDependencies'
import { ProjectAssetFolderDialog, type FolderRequest } from './ProjectAssetFolderDialog'
import type { AssetFolderOperation } from './desktopProjects'
import type { DesktopProjectController } from './useDesktopProjects'
import { GAME_COMPOSITION_DRAG_TYPE } from './game/gameAuthoring'
import type { GameProjectSourceV1 } from '@/lib/game/types'

export interface ProjectSceneTreeActions {
  disabled: boolean
  create(): void
  open(id: string): void
  rename(id: string): void
  duplicate(id: string): void
  remove(id: string): void
  importFiles(id: string, group: ProjectModelAssetGroup): void
  reimportModel?(assetId: string): void
  importFile(id: string, group: ProjectModelAssetGroup, file: File): unknown
  setAsset(id: string, group: ProjectModelAssetGroup, asset: string, attached: boolean): void
}

/** Browse live 2D and 3D scenes and the current folder's files in one tree. Native
 * paths are borrowed only from the broker. Scene commands use stable IDs. */
export function ProjectTree({ projects, scene, sceneActions, scenes2D, onImport, onPlaceMedia, onEditTexture, onHome, onClose, active3D, activeMode, imageEditor,
  gameCompositionDrag, game, onOpenGameLevel }: {
  projects: DesktopProjectController; scene: ChronoScene; sceneActions: ProjectSceneTreeActions
  scenes2D: Pick<ReturnType<typeof useProject2DScenes>, 'scenes' | 'canCreate' | 'create' | 'open' | 'rename'>
  onImport?(file: File): unknown; onPlaceMedia?(asset: Asset): void; onEditTexture?(asset: Asset): void; onHome(): void; onClose?(): void; active3D?: string; activeMode?: string
  imageEditor?: EditorStateReturn
  gameCompositionDrag?: boolean
  game?: GameProjectSourceV1
  onOpenGameLevel?(id: string): void
}) {
  const menu = useContextMenu()
  const [dependency, setDependency] = useState<DependencyRequest>()
  const trigger = useRef<HTMLElement | null>(null)
  const [menuRoot, setMenuRoot] = useState(false)
  const [search, setSearch] = useState('')
  const query = search.trim().toLocaleLowerCase()
  const [selectedKey, setSelectedKey] = useState<string>()
  const [folderRequest, setFolderRequest] = useState<FolderRequest>()
  const picker = useRef<HTMLInputElement>(null)
  const rawButton = useRef<HTMLButtonElement>(null)
  const pickerDestination = useRef<string>(undefined)
  const [clipboard, setClipboard] = useState<{ projectKey: string; source: string; kind: 'copy' | 'move' }>()
  const [dropPath, setDropPath] = useState<string>()
  const [expanded, setExpanded] = useState(new Set(['image-mode', '2d-mode', '3d-mode', '2d-scenes', '3d-scenes', 'content', 'assets', 'game']))
  const activeBranch = activeMode === 'texture' ? 'image-mode' : activeMode === '2d' || activeMode === '3d' ? activeMode + '-mode' : undefined
  useEffect(() => {
    if (activeBranch) setExpanded(value => new Set(Array.from(value).concat('assets', activeBranch)))
  }, [activeBranch])
  const [renderOutput, setRenderOutput] = useState<ProjectTreeRow['renderOutput']>()
  const tree = useMemo(() => projectTreeRows(scene, projects.tree, scenes2D.scenes, game),
    [scene.projectModelScenes, scene.assets, projects.tree, scenes2D.scenes, game])
  const raw = tree[0]?.children?.find(node => node.file?.path === 'assets/raw')
  const projectKey = projects.project?.key
  const clip = clipboard?.projectKey === projectKey ? clipboard : undefined
  const canManage = !sceneActions.disabled && !projects.busy

  /** Expand folders without changing path or scene selection. */
  const toggle = (key: string) => setExpanded(previous => {
    const next = new Set(previous)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })

  /** Reveal a successful transfer's destination without collapsing other folders. */
  const expandFolder = (key: string) => setExpanded(previous => new Set(Array.from(previous).concat(key)))

  /** Reveal the shared Raw folder even when the tree is scrolled or filtered. */
  const showRaw = () => {
    if (!raw) return
    setSearch('')
    setSelectedKey(raw.key)
    setExpanded(previous => new Set(Array.from(previous).concat('assets', raw.key)))
    requestAnimationFrame(() => {
      rawButton.current?.focus({ preventScroll: true })
      rawButton.current?.scrollIntoView({ block: 'nearest' })
    })
  }

  /** Resolve against the live tree so rename, Undo and file refresh cannot
   * leave footer commands pointing at an obsolete entry. */
  function find(nodes: ProjectTreeRow[]): ProjectTreeRow | undefined {
    for (const node of nodes) {
      if (node.key === selectedKey) return node
      const child = node.children && find(node.children)
      if (child) return child
    }
  }
  const selected = find(tree)
  const sceneId = selected?.sceneId
  const group = selected?.group
  const selectedPath = selected?.sceneSource?.path ?? selected?.file?.path
  const selectedScene = sceneId && !group
  const selectedGroup = sceneId && group && selected?.assetFolder
  const available = selectedGroup && group
    ? scene.assets.filter(asset => supportsProjectModelAsset(group, asset) && !selected.children?.some(row => row.asset?.id === asset.id))
    : []
  const importedFile = selected?.file && canDragProjectAsset(selected.file) && !selected.asset ? selected.file : undefined

  const entry = selected?.file?.assetLocation === 'entry' ? selected.file : undefined
  const directory = selected?.file?.children && selected.file.assetLocation ? selected.file.path : undefined
  const pasteTarget = directory ?? (entry ? entry.path.slice(0, entry.path.lastIndexOf('/')) : undefined)
  const canPaste = !!clip && !!pasteTarget && pasteTarget !== clip.source && !pasteTarget.startsWith(clip.source + '/')
  const saveVersion = selected?.file?.path.startsWith('versions/') && !selected.children ? selected.file : undefined
  const media = canPlaceProjectMedia(selected?.asset) ? selected.asset : undefined
  const folderCommand = (kind: FolderRequest['kind']) => {
    if (selected?.file) setFolderRequest({ kind, path: selected.file.path, name: selected.name })
  }

  /** Keep file clipboard references inside the current folder project. Cut
   * clears only after a successful move, so a collision can be retried. */
  function rememberFile(source: string, kind: 'copy' | 'move') {
    if (projectKey) setClipboard({ source, kind, projectKey })
  }

  async function pasteFiles(destination: string) {
    if (!clip || destination === clip.source || destination.startsWith(clip.source + '/')) return
    if (await projects.changeAssetFolder({ kind: clip.kind, source: clip.source, destination })) {
      if (clip.kind === 'move') setClipboard(value => value === clip ? undefined : value)
      expandFolder(destination)
    }
  }

  /** Route native file drops to the desktop picker broker. Project references
   * use the same no-overwrite operation as keyboard move and paste. */
  async function dropFile(event: DragEvent, destination: string) {
    if (!hasProjectEntryDrag(event.dataTransfer) && !event.dataTransfer.files.length) return
    event.preventDefault()
    event.stopPropagation()
    setDropPath(undefined)
    const item = getProjectEntryDrag(event.dataTransfer)
    if (item && (item.projectKey !== projectKey || item.path === destination || destination.startsWith(item.path + '/'))) return
    const success = item
      ? await projects.changeAssetFolder({ kind: event.altKey ? 'copy' : 'move', source: item.path, destination })
      : await projects.importAssetFiles(destination, Array.from(event.dataTransfer.files))
    if (success) expandFolder(destination)
  }

  async function submitFileOperation(operation: AssetFolderOperation) {
    const success = await projects.changeAssetFolder(operation)
    if (success && operation.kind === 'rename') {
      const target = operation.source.slice(0, operation.source.lastIndexOf('/') + 1) + operation.name.trim()
      setSelectedKey(target)
      setExpanded(previous => {
        const next = new Set(previous)
        previous.forEach(key => {
          if (key === operation.source || key.startsWith(operation.source + '/')) {
            next.delete(key)
            next.add(target + key.slice(operation.source.length))
          }
        })
        return next
      })
    }
    return success
  }

  const review = (request: DependencyRequest) => setDependency({ ...request, trigger: trigger.current ?? undefined })
  const unavailable = !canManage || !imageEditor
  const libraryActions = [
    projectAction('Dependency Viewer', 'layers', () => review({}), unavailable),
    projectAction('Select Unused Assets', 'assets', () => review({ unused: true }), unavailable),
  ]
  const menuItems: MenuItem[] = menuRoot
    ? projects.project ? [...libraryActions, ...projectMenuItems(projects.project, projects, !canManage), projectAction('Refresh assets', 'refresh', projects.refreshTree, projects.busy)]
      : [...libraryActions, projectAction('Project Center', 'home', onHome)]
    : !selected ? [] : [
      ...(selected.asset ? [projectAction('Find References', 'link', () => review({ assetId: selected.asset!.id }), unavailable)] : []),
      ...(selected.asset || selected.key === 'assets' ? libraryActions : []),
      ...(selectedScene ? [
        projectAction('Open viewport', 'arrow', () => (selected.scene2D ? scenes2D : sceneActions).open(sceneId), !canManage),
        ...(!selected.scene2D && !selected.sceneFile ? [
          projectAction('Duplicate 3D scene', 'copy', () => sceneActions.duplicate(sceneId), !canManage),
          projectAction('Remove 3D scene…', 'minus', () => sceneActions.remove(sceneId), !canManage),
        ] : []),
        ...(!selected.sceneFile ? [projectAction('Rename viewport…', 'edit', () => (selected.scene2D ? scenes2D : sceneActions).rename(sceneId), !canManage)] : []),
      ] : []),
      ...(selected.key === '2d-scenes' ? [projectAction('New 2D viewport…', 'plus', scenes2D.create, !canManage || !scenes2D.canCreate)] : []),
      ...(selected.key === '3d-scenes' ? [projectAction('New 3D viewport…', 'plus', sceneActions.create, !canManage)] : []),
      ...(saveVersion ? [projectAction(saveVersion.path.startsWith('versions/automatic/') ? 'Open Backup' : 'Open Version',
        'history', () => projects.restore(saveVersion), !canManage)] : []),
      ...(media && onPlaceMedia ? [projectAction('Add to scene', 'plus', () => onPlaceMedia(media), !canManage)] : []),
      ...(importedFile && (onImport || sceneId && group) ? [projectAction(sceneId && group ? 'Add to scene' : 'Import asset', 'plus', () =>
        projects.importAsset(importedFile, sceneId && group ? file => sceneActions.importFile(sceneId, group, file) : onImport!), !canManage)] : []),
      ...(selectedGroup ? [
        projectAction('Add files…', 'plus', () => sceneActions.importFiles(sceneId!, group!), !canManage),
        ...(available.length ? [{ kind: 'submenu' as const, label: 'Add from project…', disabled: !canManage,
          items: available.map(asset => projectAction(asset.name, 'link', () => sceneActions.setAsset(sceneId!, group!, asset.id, true))) }] : []),
      ] : directory ? [projectAction('Add files…', 'plus', () => {
        pickerDestination.current = directory
        picker.current?.click()
      }, !canManage)] : []),
      ...(selected.asset?.type === 'model3d' && sceneActions.reimportModel ? [
        projectAction('Reimport model…', 'refresh', () => sceneActions.reimportModel?.(selected.asset!.id), !canManage),
      ] : []),
      ...(sceneId && group && selected.asset && selected.linked ? [projectAction('Remove from folder', 'minus',
        () => sceneActions.setAsset(sceneId, group, selected.asset!.id, false), !canManage)] : []),
      ...(directory ? [projectAction('New Folder…', 'folder', () => folderCommand('create'), !canManage)] : []),
      ...(entry ? [
        { ...projectAction('Rename…', 'edit', () => folderCommand('rename'), !canManage), shortcut: 'F2' },
        { ...projectAction('Cut', 'cut', () => rememberFile(entry.path, 'move'), !canManage), shortcut: '⌘X' },
        { ...projectAction('Copy', 'copy', () => rememberFile(entry.path, 'copy'), !canManage), shortcut: '⌘C' },
      ] : []),
      ...(pasteTarget ? [{ ...projectAction('Paste', 'paste', () => { void pasteFiles(pasteTarget) }, !canManage || !canPaste), shortcut: '⌘V' }] : []),
      ...(entry ? [projectAction('Move to Folder…', 'arrow', () => folderCommand('move'), !canManage)] : []),
      ...(entry?.children ? [projectAction('Merge into Folder…', 'layers', () => folderCommand('merge'), !canManage)] : []),
      ...(projectKey && selectedPath ? [
        projectAction('Show in Finder', 'folder', () => projects.reveal(selectedPath), projects.busy),
        projectAction('Copy relative path', 'copy', () => { void navigator.clipboard.writeText(selectedPath).catch(() => undefined) }),
      ] : []),
    ]

  /** A scene row separates its disclosure from its open/rename shortcuts. */
  const rows = (nodes: ProjectTreeRow[], level = 0) => <ul aria-label={level ? undefined : 'Project files'}>
    {nodes.map(node => {
      const isScene = !!node.sceneId && !node.group
      const folderRow = !!node.children && !isScene
      const actions = node.scene2D ? scenes2D : sceneActions
      const open = expanded.has(node.key) || !!query
      const current = (node.active && (!activeMode || activeMode === '2d')) || (!!active3D && !node.scene2D && isScene && active3D === node.sceneId)
      const icon = projectTreeIcon(node)
      const file = node.file
      const openVersion = canManage && !node.children && file?.path.startsWith('versions/') ? () => projects.restore(file) : undefined
      const texture = node.asset
      const openTexture = canManage && texture && isTextureAsset(texture) && onEditTexture
        ? () => onEditTexture(texture) : undefined
      const gameLevelId = node.gameLevelId
      const openGame = canManage && gameLevelId && onOpenGameLevel ? () => onOpenGameLevel(gameLevelId) : undefined
      const openSource = canManage && file?.assetLocation === 'entry' && /\.chorono(?:image)?\.json$/i.test(file.name)
        ? () => void projects.openProjectFile(file) : undefined
      const openFile = node.renderOutput ? () => setRenderOutput(node.renderOutput) : openGame ?? openVersion ?? openTexture ?? openSource
      const entryPath = file?.assetLocation === 'entry' ? file.path : undefined
      const folderPath = file?.assetLocation && file.children ? file.path : undefined
      const destination = folderPath ?? (entryPath ? entryPath.slice(0, entryPath.lastIndexOf('/')) : undefined)
      const draggable = !!projectKey && canManage && (!!entryPath || !!onImport && !!file && canDragProjectAsset(file) ||
        !!onPlaceMedia && canPlaceProjectMedia(node.asset))
      const compositionDrag = gameCompositionDrag && canManage && node.scene2D && !node.sceneFile ? node.sceneId : undefined
      return <li key={node.key}>
        <div className="desktop-project-node" style={{ paddingInlineStart: 5 + level * 16 }}>
          {isScene && node.children ? <button type="button" className="desktop-project-disclosure" aria-label={`${open ? 'Collapse' : 'Expand'} ${node.name}`}
            aria-expanded={open} disabled={!!query} onClick={() => toggle(node.key)}><WelcomeIcon name="chevron" size={12} /></button>
            : !folderRow && <span className="desktop-project-disclosure-spacer" aria-hidden="true" />}
          <button type="button" ref={node.key === raw?.key ? rawButton : undefined} className="desktop-project-tree-row" aria-expanded={node.children && !isScene ? open : undefined}
            aria-pressed={isScene || !node.children ? selectedKey === node.key : undefined}
            data-project-cut={clip?.kind === 'move' && clip.source === file?.path || undefined}
            data-project-drop-target={!!folderPath && dropPath === folderPath || undefined}
            aria-current={node.key === activeBranch ? 'location' : current ? 'true' : undefined}
            data-project-asset={node.asset?.id}
            data-project-scene-file={node.sceneFile ? file?.path : undefined}
            data-project-2d-scene={node.scene2D && !node.sceneFile ? node.sceneId : undefined}
            data-project-scene={isScene && !node.scene2D && !node.sceneFile ? node.sceneId : undefined} data-project-model-group={node.assetFolder ? node.group : undefined}
            onClick={() => { setSelectedKey(node.key); if (node.children && !isScene && !query) toggle(node.key) }}
            onDoubleClick={isScene && canManage ? () => actions.open(node.sceneId!) : openFile}
            onContextMenu={event => { trigger.current = event.currentTarget; setSelectedKey(node.key); setMenuRoot(false); menu.open(event) }}
            onKeyDown={event => {
              if (isContextKey(event)) {
                event.preventDefault(); event.stopPropagation()
                trigger.current = event.currentTarget; setSelectedKey(node.key); setMenuRoot(false); menu.open(contextMenuAnchor(event.currentTarget))
                return
              }
              const modifier = event.metaKey || event.ctrlKey
              const key = event.key.toLowerCase()
              if (modifier && !event.altKey && !event.shiftKey && (key === 'c' || key === 'x' || key === 'v')) {
                event.stopPropagation()
                if (!canManage) return
                if (key === 'v' && destination && clip) {
                  event.preventDefault()
                  void pasteFiles(destination)
                } else if ((key === 'c' || key === 'x') && entryPath) {
                  event.preventDefault()
                  rememberFile(entryPath, key === 'x' ? 'move' : 'copy')
                }
                return
              }
              if (event.key === 'F2' && canManage && entryPath) {
                event.preventDefault()
                event.stopPropagation()
                setFolderRequest({ kind: 'rename', path: entryPath, name: node.name })
                return
              }
              if (openFile && event.key === 'Enter') {
                event.preventDefault(); event.stopPropagation()
                openFile()
                return
              }
              if (!isScene || !canManage || (event.key !== 'Enter' && (event.key !== 'F2' || node.sceneFile))) return
              event.preventDefault(); event.stopPropagation()
              if (event.key === 'F2') actions.rename(node.sceneId!)
              else actions.open(node.sceneId!)
            }}
            onCopy={entryPath && canManage ? event => {
              event.preventDefault()
              rememberFile(entryPath, 'copy')
            } : undefined}
            onCut={entryPath && canManage ? event => {
              event.preventDefault()
              rememberFile(entryPath, 'move')
            } : undefined}
            onPaste={destination && canManage ? event => {
              const files = Array.from(event.clipboardData.files)
              if (!files.length && !clip) return
              event.preventDefault()
              event.stopPropagation()
              if (files.length) void projects.importAssetFiles(destination, files).then(success => {
                if (success) expandFolder(destination)
              })
              else void pasteFiles(destination)
            } : undefined}
            draggable={draggable || !!compositionDrag}
            onDragStart={event => {
              if (compositionDrag) {
                event.dataTransfer.effectAllowed = 'copy'
                event.dataTransfer.setData(GAME_COMPOSITION_DRAG_TYPE, compositionDrag)
              } else if (draggable && projectKey) startProjectAssetDrag(event.dataTransfer, projectKey, file, node.asset, !!onImport || !!onPlaceMedia)
              else event.preventDefault()
            }}
            onDragEnd={() => setDropPath(undefined)}
            onDragOver={folderPath && canManage ? event => {
              const internal = hasProjectEntryDrag(event.dataTransfer)
              if (!internal && !event.dataTransfer.types.includes('Files')) return
              event.preventDefault()
              event.stopPropagation()
              event.dataTransfer.dropEffect = internal && !event.altKey ? 'move' : 'copy'
              setDropPath(folderPath)
            } : undefined}
            onDragLeave={folderPath ? event => {
              if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
                setDropPath(previous => previous === folderPath ? undefined : previous)
              }
            } : undefined}
            onDrop={folderPath && canManage ? event => { void dropFile(event, folderPath) } : undefined}
            title={node.sceneSource?.path ?? file?.path ?? (isScene ? 'Double-click or Enter to open · F2 to rename' : openTexture ? 'Open in Texture Edit' : node.name)}>
            {folderRow && <span className="desktop-project-chevron" aria-hidden="true"><WelcomeIcon name="chevron" size={12} /></span>}
            <span className="desktop-project-icon" data-icon={icon}><WelcomeIcon name={icon} size={15} /></span>
            <span className="desktop-project-label">{node.name}</span>
            {(node.key === '2d-scenes' || node.key === '3d-scenes') &&
              <small className="desktop-project-count" aria-hidden="true">{node.children?.length}</small>}
          </button>
        </div>
        {node.children && open && rows(node.children, level + 1)}
      </li>
    })}
  </ul>

  const visibleTree = filterProjectTree(tree, query)
  const hubDestination = (rows: ProjectTreeRow[]): string | undefined => {
    for (const row of rows) {
      if (row.file && row.file.path === selectedPath && row.children && row.file.assetLocation) return row.file.path
      const found = row.children && hubDestination(row.children)
      if (found) return found
    }
  }
  return <section className="desktop-project-tree" aria-label="Project tree">
    <header className="desktop-project-tree-title" onContextMenu={event => { trigger.current = event.currentTarget.querySelector('button[aria-haspopup]'); setMenuRoot(true); menu.open(event) }}>
      <WelcomeIcon name="assets" size={16} />
      <strong title={projects.project?.folder}>{projects.project?.name ?? scene.composition.id ?? 'Project'}</strong>
      {raw && <button type="button" className="desktop-project-button" aria-label="Open Raw folder" onClick={showRaw}>Raw</button>}
      <button type="button" className="desktop-menu-trigger" aria-label="Project actions" aria-haspopup="menu"
        onClick={event => { trigger.current = event.currentTarget; setMenuRoot(true); menu.open(contextMenuAnchor(event.currentTarget)) }}><WelcomeIcon name="more" size={16} /></button>
      {onClose && <button type="button" className="desktop-menu-trigger" aria-label="Hide Project panel" title="Hide Project panel" onClick={onClose}>×</button>}
    </header>
    {projectKey && canManage && <HubAssetPicker projectKey={projectKey}
      folder={hubDestination(tree) ?? 'assets/raw'} />}
    <div className="desktop-project-filter"><input type="search" aria-label="Filter project assets" placeholder="Filter assets…"
      value={search} onChange={event => setSearch(event.currentTarget.value)} /></div>
    <div className="desktop-project-tree-files">{rows(visibleTree)}
      {!!query && !visibleTree.length && <p className="desktop-project-tree-empty">No matching assets.</p>}
    </div>
    {menu.state && !!menuItems.length && <ContextMenu {...menu.state} items={menuItems} onClose={menu.close} autoFocus />}
    <input ref={picker} type="file" multiple hidden onChange={event => {
      const destination = pickerDestination.current
      const files = Array.from(event.currentTarget.files ?? [])
      event.currentTarget.value = ''
      if (destination && files.length) void projects.importAssetFiles(destination, files).then(success => {
        if (success) expandFolder(destination)
      })
    }} />
    {dependency && imageEditor && !unavailable && <ProjectDependencies request={dependency} editor={imageEditor} onClose={() => setDependency(undefined)} />}
    {folderRequest && <ProjectAssetFolderDialog request={folderRequest} tree={tree} error={projects.error}
      onClose={() => setFolderRequest(undefined)} onSubmit={submitFileOperation} />}
    {renderOutput && projectKey && <ModelRenderResultDialog scope={[projectKey, renderOutput.sceneId]} jobId={renderOutput.jobId}
      firstFrame={renderOutput.firstFrame} editor={canManage ? imageEditor : undefined} onClose={() => setRenderOutput(undefined)} />}
    {selectedPath && <footer className="desktop-project-tree-tools">
      <p className="desktop-project-path" aria-label="Project file path" title={selectedPath}>{selectedPath}</p>
    </footer>}
  </section>
}
