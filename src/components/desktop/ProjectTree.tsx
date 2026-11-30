'use client'

import { useMemo, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import { supportsProjectModelAsset, type ProjectModelAssetGroup } from '@/lib/model3d/source/projectModelScenes'
import { canDragProjectAsset, startProjectAssetDrag } from './projectAssetDrag'
import { projectTreeRows, type ProjectTreeRow } from './projectTreeRows'
import type { useProject2DScenes } from './useProject2DScenes'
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
export function ProjectTree({ projects, scene, sceneActions, scenes2D, onImport, onHome, onClose }: {
  projects: DesktopProjectController; scene: ChronoScene; sceneActions: ProjectSceneTreeActions
  scenes2D: Pick<ReturnType<typeof useProject2DScenes>, 'scenes' | 'canCreate' | 'create' | 'open' | 'rename'>
  onImport?(file: File): unknown; onHome(): void; onClose?(): void
}) {
  const [selectedKey, setSelectedKey] = useState<string>()
  const [expanded, setExpanded] = useState(new Set(['2d-scenes', '3d-scenes', 'content', 'assets']))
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

  /** A scene row separates its disclosure from its open/rename shortcuts. */
  const rows = (nodes: ProjectTreeRow[], level = 0) => <ul aria-label={level ? undefined : 'Project files'}>
    {nodes.map(node => {
      const isScene = !!node.sceneId && !node.group
      const actions = node.scene2D ? scenes2D : sceneActions
      const open = expanded.has(node.key)
      const file = node.file
      const draggable = !!onImport && !!projects.project && !!file && canDragProjectAsset(file)
      return <li key={node.key}>
        <div className="desktop-project-node" style={{ paddingInlineStart: 5 + level * 13 }}>
          {isScene && node.children && <button type="button" className="desktop-project-disclosure" aria-label={`${open ? 'Collapse' : 'Expand'} ${node.name}`}
            aria-expanded={open} onClick={() => toggle(node.key)}>{open ? '▾' : '▸'}</button>}
          <button type="button" className="desktop-project-tree-row" aria-expanded={node.children && !isScene ? open : undefined}
            aria-pressed={isScene || !node.children ? selectedKey === node.key : undefined}
            aria-current={node.active ? 'true' : undefined}
            data-project-scene-file={node.sceneFile ? file?.path : undefined}
            data-project-2d-scene={node.scene2D && !node.sceneFile ? node.sceneId : undefined}
            data-project-scene={isScene && !node.scene2D && !node.sceneFile ? node.sceneId : undefined} data-project-model-group={node.assetFolder ? node.group : undefined}
            onClick={() => { setSelectedKey(node.key); if (node.children && !isScene) toggle(node.key) }}
            onDoubleClick={isScene && canManage ? () => actions.open(node.sceneId!) : undefined}
            onKeyDown={event => {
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
            title={node.sceneSource?.path ?? file?.path ?? (isScene ? 'Double-click or Enter to open · F2 to rename' : node.name)}>
            {!isScene && <span aria-hidden="true">{node.children ? open ? '▾' : '▸' : '·'}</span>}
            {node.active && <span aria-hidden="true">●</span>}
            <span>{node.name}</span>
            {!isScene && !!node.group && !!node.children && <small className="desktop-project-count" aria-hidden="true">{node.children.length}</small>}
          </button>
        </div>
        {node.children && open && rows(node.children, level + 1)}
      </li>
    })}
  </ul>

  return <section className="desktop-project-tree" aria-label="Project tree">
    <header className="desktop-project-tree-title">
      <strong title={projects.project?.folder}>{projects.project?.name ?? scene.composition.id ?? 'Project'}</strong>
      {onClose && <button type="button" className="desktop-menu-trigger" aria-label="Close Project" onClick={onClose}>×</button>}
    </header>
    <div className="desktop-project-tree-tools">
      <button type="button" className="desktop-project-button" disabled={!canManage || !scenes2D.canCreate} onClick={scenes2D.create}>New 2D scene…</button>
      <button type="button" className="desktop-project-button" disabled={!canManage} onClick={sceneActions.create}>New 3D scene…</button>
      {hasProject ? <>
        <button type="button" className="desktop-project-button" disabled={projects.busy || !!selected && !selectedPath}
          onClick={() => projects.reveal(selectedPath ?? '')}>Show in Finder</button>
        <button type="button" className="desktop-menu-trigger" disabled={projects.busy} onClick={projects.refreshTree}>Refresh</button>
      </> : <button type="button" className="desktop-menu-trigger" onClick={onHome}>Project Center</button>}
    </div>
    <div className="desktop-project-tree-files">{rows(tree)}</div>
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
