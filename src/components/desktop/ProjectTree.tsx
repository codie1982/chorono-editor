'use client'

import { useMemo, useState } from 'react'
import type { Asset, ChronoScene } from '@/lib/types'
import { supportsProjectModelAsset, type ProjectModelAssetGroup } from '@/lib/model3d/source/projectModelScenes'
import { canDragProjectAsset, startProjectAssetDrag } from './projectAssetDrag'
import { isTextureAsset } from '../panels/assets/textureAssetDrag'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import ContextMenu, { useContextMenu, type MenuItem } from '@/components/ui/ContextMenu'
import { contextMenuAnchor, isContextKey, projectAction, projectMenuItems } from './projectMenus'
import { filterProjectTree, projectTreeIcon, projectTreeRows, type ProjectTreeRow } from './projectTreeRows'
import type { useProject2DScenes } from './useProject2DScenes'
import { ProjectAssetFolderDialog, type FolderRequest } from './ProjectAssetFolderDialog'
import type { DesktopProjectController } from './useDesktopProjects'

export interface ProjectSceneTreeActions {
  disabled: boolean
  create(): void
  open(id: string): void
  rename(id: string): void
  importFiles(id: string, group: ProjectModelAssetGroup): void
  importFile(id: string, group: ProjectModelAssetGroup, file: File): unknown
  setAsset(id: string, group: ProjectModelAssetGroup, asset: string, attached: boolean): void
}

/** Browse live 2D and 3D scenes and the current folder's files in one tree. Native
 * paths are borrowed only from the broker. Scene commands use stable IDs. */
export function ProjectTree({ projects, scene, sceneActions, scenes2D, onImport, onEditTexture, onHome, onClose, active3D }: {
  projects: DesktopProjectController; scene: ChronoScene; sceneActions: ProjectSceneTreeActions
  scenes2D: Pick<ReturnType<typeof useProject2DScenes>, 'scenes' | 'canCreate' | 'create' | 'open' | 'rename'>
  onImport?(file: File): unknown; onEditTexture?(asset: Asset): void; onHome(): void; onClose?(): void; active3D?: string
}) {
  const menu = useContextMenu()
  const [menuRoot, setMenuRoot] = useState(false)
  const [search, setSearch] = useState('')
  const query = search.trim().toLocaleLowerCase()
  const [selectedKey, setSelectedKey] = useState<string>()
  const [folderRequest, setFolderRequest] = useState<FolderRequest>()
  const [expanded, setExpanded] = useState(new Set(['2d-mode', '3d-mode', '2d-scenes', '3d-scenes', 'content', 'assets']))
  const tree = useMemo(() => projectTreeRows(scene, projects.tree, scenes2D.scenes), [scene.projectModelScenes, scene.assets, projects.tree, scenes2D.scenes])
  const hasProject = !!projects.project
  const canManage = !sceneActions.disabled && !projects.busy

  /** Expand folders without changing path or scene selection. */
  const toggle = (key: string) => setExpanded(previous => {
    const next = new Set(previous)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  })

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

  const modePath = selected?.modePath
  const segments = modePath?.split('/') ?? []
  const customItem = segments.length > 3 ||
    segments.length === 3 && !['audio', 'fonts', 'images', 'models', 'other', 'textures', 'videos'].includes(segments[2])
  const folderCommand = (kind: FolderRequest['kind']) => {
    if (selected && modePath) setFolderRequest({ kind, path: modePath, name: selected.name })
  }

  const menuItems: MenuItem[] = menuRoot
    ? projects.project ? [...projectMenuItems(projects.project, projects, !canManage), projectAction('Refresh assets', 'refresh', projects.refreshTree, projects.busy)]
      : [projectAction('Project Center', 'home', onHome)]
    : !selected ? [] : [
      ...(selectedScene ? [
        projectAction('Open viewport', 'arrow', () => (selected.scene2D ? scenes2D : sceneActions).open(sceneId), !canManage),
        ...(!selected.sceneFile ? [projectAction('Rename viewport…', 'edit', () => (selected.scene2D ? scenes2D : sceneActions).rename(sceneId), !canManage)] : []),
      ] : []),
      ...(selected.key === '2d-scenes' ? [projectAction('New 2D viewport…', 'plus', scenes2D.create, !canManage || !scenes2D.canCreate)] : []),
      ...(selected.key === '3d-scenes' ? [projectAction('New 3D viewport…', 'plus', sceneActions.create, !canManage)] : []),
      ...(hasProject && modePath && selected.children ? [projectAction('New Folder…', 'folder', () => folderCommand('create'), !canManage)] : []),
      ...(hasProject && customItem ? [projectAction('Move to Folder…', 'arrow', () => folderCommand('move'), !canManage)] : []),
      ...(hasProject && customItem && selected.children ? [projectAction('Merge into Folder…', 'layers', () => folderCommand('merge'), !canManage)] : []),
      ...(selectedGroup ? [projectAction('Add files…', 'plus', () => sceneActions.importFiles(sceneId!, group!), !canManage)] : []),
      ...(importedFile && onImport ? [projectAction('Import asset', 'plus', () => projects.importAsset(importedFile,
        sceneId && group ? file => sceneActions.importFile(sceneId, group, file) : onImport), !canManage)] : []),
      ...(hasProject && selectedPath ? [projectAction('Show in Finder', 'folder', () => projects.reveal(selectedPath), projects.busy)] : []),
      ...(hasProject && selectedPath ? [projectAction('Copy relative path', 'copy', () => { void navigator.clipboard.writeText(selectedPath).catch(() => undefined) })] : []),
    ]

  /** A scene row separates its disclosure from its open/rename shortcuts. */
  const rows = (nodes: ProjectTreeRow[], level = 0) => <ul aria-label={level ? undefined : 'Project files'}>
    {nodes.map(node => {
      const isScene = !!node.sceneId && !node.group
      const actions = node.scene2D ? scenes2D : sceneActions
      const open = expanded.has(node.key) || !!query
      const current = node.active || (!!active3D && !node.scene2D && isScene && active3D === node.sceneId)
      const icon = projectTreeIcon(node)
      const file = node.file
      const texture = node.asset
      const openTexture = canManage && texture && isTextureAsset(texture) && onEditTexture
        ? () => onEditTexture(texture) : undefined
      const draggable = !!onImport && !!projects.project && !!file && canDragProjectAsset(file)
      return <li key={node.key}>
        <div className="desktop-project-node" style={{ paddingInlineStart: 5 + level * 13 }}>
          {isScene && node.children ? <button type="button" className="desktop-project-disclosure" aria-label={`${open ? 'Collapse' : 'Expand'} ${node.name}`}
            aria-expanded={open} disabled={!!query} onClick={() => toggle(node.key)}><WelcomeIcon name="chevron" size={12} /></button>
            : <span className="desktop-project-disclosure-spacer" aria-hidden="true" />}
          <button type="button" className="desktop-project-tree-row" aria-expanded={node.children && !isScene ? open : undefined}
            aria-pressed={isScene || !node.children ? selectedKey === node.key : undefined}
            aria-current={current ? 'true' : undefined}
            data-project-scene-file={node.sceneFile ? file?.path : undefined}
            data-project-2d-scene={node.scene2D && !node.sceneFile ? node.sceneId : undefined}
            data-project-scene={isScene && !node.scene2D && !node.sceneFile ? node.sceneId : undefined} data-project-model-group={node.assetFolder ? node.group : undefined}
            onClick={() => { setSelectedKey(node.key); if (node.children && !isScene && !query) toggle(node.key) }}
            onDoubleClick={isScene && canManage ? () => actions.open(node.sceneId!) : openTexture}
            onContextMenu={event => { setSelectedKey(node.key); setMenuRoot(false); menu.open(event) }}
            onKeyDown={event => {
              if (isContextKey(event)) {
                event.preventDefault(); event.stopPropagation()
                setSelectedKey(node.key); setMenuRoot(false); menu.open(contextMenuAnchor(event.currentTarget))
                return
              }
              if (openTexture && event.key === 'Enter') {
                event.preventDefault(); event.stopPropagation()
                openTexture()
                return
              }
              if (!isScene || !canManage || (event.key !== 'Enter' && (event.key !== 'F2' || node.sceneFile))) return
              event.preventDefault(); event.stopPropagation()
              if (event.key === 'F2') actions.rename(node.sceneId!)
              else actions.open(node.sceneId!)
            }}
            draggable={draggable}
            onDragStart={event => {
              if (draggable && file && projects.project) startProjectAssetDrag(event.dataTransfer, projects.project.key, file)
              else event.preventDefault()
            }}
            title={node.sceneSource?.path ?? file?.path ?? (isScene ? 'Double-click or Enter to open · F2 to rename' : openTexture ? 'Open in Texture Edit' : node.name)}>
            {!isScene && node.children && <span className="desktop-project-chevron" aria-hidden="true"><WelcomeIcon name="chevron" size={12} /></span>}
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
  return <section className="desktop-project-tree" aria-label="Project tree">
    <header className="desktop-project-tree-title" onContextMenu={event => { setMenuRoot(true); menu.open(event) }}>
      <WelcomeIcon name="assets" size={16} />
      <strong title={projects.project?.folder}>{projects.project?.name ?? scene.composition.id ?? 'Project'}</strong>
      <button type="button" className="desktop-menu-trigger" aria-label="Project actions" aria-haspopup="menu"
        onClick={event => { setMenuRoot(true); menu.open(contextMenuAnchor(event.currentTarget)) }}><WelcomeIcon name="more" size={16} /></button>
      {onClose && <button type="button" className="desktop-menu-trigger" aria-label="Close Project" onClick={onClose}>×</button>}
    </header>
    <div className="desktop-project-filter"><input type="search" aria-label="Filter project assets" placeholder="Filter assets…"
      value={search} onChange={event => setSearch(event.currentTarget.value)} /></div>
    <div className="desktop-project-tree-files">{rows(visibleTree)}
      {!!query && !visibleTree.length && <p className="desktop-project-tree-empty">No matching assets.</p>}
    </div>
    {menu.state && !!menuItems.length && <ContextMenu {...menu.state} items={menuItems} onClose={menu.close} autoFocus />}
    {folderRequest && <ProjectAssetFolderDialog request={folderRequest} tree={tree} error={projects.error}
      onClose={() => setFolderRequest(undefined)} onSubmit={projects.changeAssetFolder} />}
    <footer className="desktop-project-tree-tools">
      {selectedPath && <p className="desktop-project-path" aria-label="Project file path" title={selectedPath}>{selectedPath}</p>}
      {selectedScene && hasProject && !selectedPath && <p className="desktop-project-path">Save Project to create the scene file.</p>}
      {selectedScene && <>
        <button type="button" className="desktop-project-button" disabled={!canManage} onClick={() => (selected?.scene2D ? scenes2D : sceneActions).open(sceneId)}>Open scene</button>
        {!selected?.sceneFile && <button type="button" className="desktop-project-button" disabled={!canManage}
          onClick={() => (selected?.scene2D ? scenes2D : sceneActions).rename(sceneId)}>Rename scene…</button>}
      </>}
      {selectedGroup && sceneId && group && <>
        <button type="button" className="desktop-project-button" disabled={!canManage} onClick={() => sceneActions.importFiles(sceneId, group)}>Add files…</button>
        <select aria-label="Add existing project asset" className="desktop-project-button min-w-0 max-w-full" value="" disabled={!canManage || !available.length}
          onChange={event => { if (event.target.value) sceneActions.setAsset(sceneId, group, event.target.value, true) }}>
          <option value="">Add from project…</option>
          {available.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
        </select>
      </>}
      {sceneId && group && selected?.asset && selected.linked &&
        <button type="button" className="desktop-project-button" disabled={!canManage}
          onClick={() => sceneActions.setAsset(sceneId, group, selected.asset!.id, false)}>Remove from folder</button>}
      {importedFile && (sceneId && group ? <button type="button" className="desktop-project-button" disabled={!canManage}
        onClick={() => projects.importAsset(importedFile, file => sceneActions.importFile(sceneId, group, file))}>Add to scene</button>
        : onImport && <button type="button" className="desktop-project-button" disabled={projects.busy}
          onClick={() => projects.importAsset(importedFile, onImport)}>Import Asset</button>)}
      {selected?.file?.path.startsWith('versions/') && !selected.children &&
        <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={() => projects.restore(selected.file!)}>Open Version</button>}
      {hasProject && <button type="button" className="desktop-project-button" disabled={projects.busy || sceneActions.disabled}
        onClick={() => projects.save(true)}>Save Version</button>}
    </footer>
  </section>
}
