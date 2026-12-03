'use client'

import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import ContextMenu, { useContextMenu, type MenuItem } from '@/components/ui/ContextMenu'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { isGameLibraryFolder } from '@/lib/game/libraryFolders'
import type { GameProjectSourceV1 } from '@/lib/game/types'
import type { ChronoScene } from '@/lib/types'
import type { ProjectFile } from '../desktopProjects'
import { ProjectAssetFolderDialog } from '../ProjectAssetFolderDialog'
import { ProjectSceneNameDialog } from '../ProjectSceneNameDialog'
import type { DesktopProjectController } from '../useDesktopProjects'
import { GAME_COMPOSITION_DRAG_TYPE, type GameCompositionOption } from './gameAuthoring'
import {
  filterGameLibrary, GAME_DEFINITION_DRAG_TYPE, GAME_LIBRARY_ASSET_TYPES, GAME_LIBRARY_KIND,
  gameLibraryBreadcrumbs, makeGameLibraryCatalog, type GameLibraryFilterType, type GameLibraryItem,
} from './gameLibraryCatalog'
import { GameLibraryCards, GameLibrarySettings, GameLibrarySources, libraryIcon, libraryViewDefaults } from './GameLibraryViews'
import styles from './gameContentLibrary.module.css'

/** Native and production workspaces remain the owners of source operations. */
export interface GameLibraryHost {
  scene: Pick<ChronoScene, 'assets' | 'projectModelScenes'>
  project: Pick<DesktopProjectController, 'project' | 'tree' | 'busy' | 'error' | 'changeAssetFolder' | 'importAssetFiles' | 'reveal'>
  previews?: ReadonlyMap<string, string>
  onOpenComposition(id: string): void
  onOpenModel(id: string): void
  onOpenFile?(file: ProjectFile): void
  onNewComposition?(folder?: string): void
  onNewModel?(folder?: string): void
  onSave(): void
  onInspect?(item: GameLibraryItem | undefined): void
}

interface GameContentLibraryProps {
  source?: GameProjectSourceV1
  compositions: readonly GameCompositionOption[]
  host?: GameLibraryHost
  locked: boolean
  onCreateLevel(name: string, folder?: string): string | undefined
  onCreateDefinition?(name: string, folder?: string): string | undefined
  onOpenLevel(id: string): void
  onOpenDefinition?(id: string): void
  onPlaceComposition(composition: GameCompositionOption): void
  onPlaceDefinition?(id: string): void
}

type Navigation = { entries: string[]; index: number }
const emptyScene: GameLibraryHost['scene'] = { assets: [] }
const emptyTree: ProjectFile[] = []

/** Read project-local shortcuts. Bad or unavailable storage does not prevent
 * browsing the project or pinning shortcuts for the current session. */
function storedFavorites(key: string): string[] {
  try {
    const values: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]')
    return Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string') : []
  } catch { return [] }
}

/** Browse Game and shared project records without importing source state into
 * the navigator. Native commands target the currently selected folder path. */
export function GameContentLibrary({ source, host, locked, compositions, onCreateLevel, onCreateDefinition,
  onOpenLevel, onOpenDefinition, onPlaceComposition, onPlaceDefinition }: GameContentLibraryProps) {
  const scene = host?.scene ?? emptyScene
  const project = host?.project
  const tree = project?.tree ?? emptyTree
  const previews = host?.previews
  const scope = project?.project?.id ?? source?.games[0]?.id ?? 'portable'
  const catalog = useMemo(() => makeGameLibraryCatalog({ source, scene, tree, compositions, previews }),
    [source, scene, tree, compositions, previews])
  const [navigation, setNavigation] = useState<Navigation>({ entries: ['game'], index: 0 })
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set(['game']))
  const [active, setActive] = useState<GameLibraryItem>()
  const [favorites, setFavorites] = useState(() => storedFavorites('chorono.game.library.favorites.' + scope))
  const [settings, setSettings] = useState(libraryViewDefaults)
  const [query, setQuery] = useState('')
  const [type, setType] = useState<GameLibraryFilterType>('all')
  const [folderRequest, setFolderRequest] = useState<string>()
  const [sourceRequest, setSourceRequest] = useState<{ kind: 'game-level' | 'game-definition'; folder?: string }>()
  const fileInput = useRef<HTMLInputElement>(null)
  const addTrigger = useRef<HTMLButtonElement>(null)
  const menu = useContextMenu()

  const folder = catalog.folders.get(navigation.entries[navigation.index]) ?? catalog.folders.get('game')!
  const crumbs = gameLibraryBreadcrumbs(catalog, folder.id)
  const items = useMemo(() => filterGameLibrary(catalog, folder.id, { ...settings, query, type }),
    [catalog, folder.id, settings, query, type])
  const byId = useMemo(() => {
    const results = new Map<string, GameLibraryItem>()
    catalog.contents.forEach(cards => {
      for (const item of cards) if (!results.has(item.id)) results.set(item.id, item)
    })
    return results
  }, [catalog])
  const byFolder = active && catalog.contents.get(active.folder)?.find(item => item.id === active.id)
  const selected = active ? byFolder ?? byId.get(active.id) : undefined
  const folderPath = folder.file?.assetLocation && folder.file.path
  const canUseFiles = !locked && !!folderPath && !!project?.project && !project.busy
  const gameDestination = isGameLibraryFolder(folder.id) && folder.id !== 'game' ? folder.id : undefined
  const canCreateSource = !locked && (!folder.id.startsWith('game/') || !!gameDestination)
  const placement = selected?.kind === 'composition' ? compositions.find(option => option.id === selected.sourceId) : undefined
  const inspect = host?.onInspect

  // Keep Asset Details aligned with owner edits and undo while a card is selected.
  useEffect(() => {
    if (!active || (selected && active.name === selected.name && active.folder === selected.folder
      && active.path === selected.path && active.preview === selected.preview && active.previewPath === selected.previewPath
      && active.previewMime === selected.previewMime)) return
    setActive(selected)
    inspect?.(selected)
  }, [active, selected, inspect])

  /** Keep navigation selection distinct from active objects in the level. */
  const select = (item?: GameLibraryItem) => { setActive(item); inspect?.(item) }

  /** Choose a folder, revealing its source ancestors and recording one visit. */
  const showFolder = (id: string, index?: number) => {
    if (id === folder.id || !catalog.folders.has(id)) return
    setNavigation(previous => index === undefined
      ? { entries: [...previous.entries.slice(0, previous.index + 1), id], index: previous.index + 1 }
      : { ...previous, index })
    setExpanded(previous => new Set([...Array.from(previous), ...gameLibraryBreadcrumbs(catalog, id).map(node => node.id)]))
    select()
  }

  /** Move through the valid part of the browser history after a folder change. */
  const priorLocation = (offset: -1 | 1) => {
    for (let index = navigation.index + offset; index >= 0 && index < navigation.entries.length; index += offset) {
      if (navigation.entries[index] !== folder.id && catalog.folders.has(navigation.entries[index])) return index
    }
    return undefined
  }
  const back = priorLocation(-1), forward = priorLocation(1)

  /** Send activation to the original editor or navigate a folder card. */
  const open = (item: GameLibraryItem) => {
    if (item.kind === 'folder') { if (item.sourceId) showFolder(item.sourceId); return }
    select(item)
    if (locked) return
    if (item.kind === 'level' && item.sourceId) onOpenLevel(item.sourceId)
    if (item.kind === 'definition' && item.sourceId) onOpenDefinition?.(item.sourceId)
    if (item.kind === 'composition' && item.sourceId) host?.onOpenComposition(item.sourceId)
    if (item.kind === 'model' && item.sourceId) host?.onOpenModel(item.sourceId)
    if (item.file && (item.kind === 'file' || item.kind === 'asset')) host?.onOpenFile?.(item.file)
  }
  const canOpen = selected && (selected.kind === 'level' || !!(selected.kind === 'definition' && onOpenDefinition)
    || !!(host && (selected.kind === 'model' || selected.kind === 'composition' || (selected.file && host.onOpenFile))))

  /** Save explicit shortcuts by stable source ID, including renamed sources. */
  const toggleFavorite = (item: GameLibraryItem) => {
    const next = favorites.includes(item.id) ? favorites.filter(id => id !== item.id) : [...favorites, item.id]
    setFavorites(next)
    try { window.localStorage.setItem('chorono.game.library.favorites.' + scope, JSON.stringify(next)) } catch { /* Session-only. */ }
  }
  const favoriteItems = favorites.flatMap(id => { const item = byId.get(id); return item ? [item] : [] })

  /** Keep the menu anchor in the control's owner document. */
  const showAddMenu = (event: MouseEvent<HTMLButtonElement>) => {
    if (menu.isOpen) { menu.close(); return }
    const { left, bottom } = event.currentTarget.getBoundingClientRect()
    menu.open({ clientX: left, clientY: bottom })
  }

  const addItems: MenuItem[] = [
    { kind: 'submenu', label: 'Get content', items: [
      { kind: 'action', label: 'Import files', disabled: !canUseFiles, onSelect: () => fileInput.current?.click(),
        disabledReason: 'Select a folder in a saved project.' },
    ] },
    { kind: 'action', label: 'New folder', disabled: !canUseFiles, icon: <WelcomeIcon name="folder" size={15} />,
      onSelect: () => { if (folderPath) setFolderRequest(folderPath) }, disabledReason: 'Select a folder in a saved project.' },
    { kind: 'separator' },
    { kind: 'action', label: 'Level', disabled: !canCreateSource, icon: <WelcomeIcon name="grid" size={15} />,
      onSelect: () => setSourceRequest({ kind: 'game-level', folder: gameDestination }) },
    ...(onCreateDefinition ? [{ kind: 'action' as const, label: 'Object definition', disabled: !canCreateSource,
      icon: <WelcomeIcon name="box" size={15} />,
      onSelect: () => setSourceRequest({ kind: 'game-definition', folder: gameDestination }) }] : []),
    ...(canCreateSource && (host?.onNewComposition || host?.onNewModel) ? [{ kind: 'submenu' as const, label: 'Production assets', items: [
      ...(host?.onNewComposition ? [{ kind: 'action' as const, label: '2D composition', onSelect: () => host.onNewComposition?.(gameDestination) }] : []),
      ...(host?.onNewModel ? [{ kind: 'action' as const, label: '3D scene', onSelect: () => host.onNewModel?.(gameDestination) }] : []),
    ] }] : []),
  ]

  return <section className={styles.library} aria-label="Content Library">
    <div className={styles.libraryBar}>
      <div className={styles.toolbar} role="group" aria-label="Content Library actions">
        <button ref={addTrigger} type="button" className="desktop-project-button" disabled={locked}
          aria-expanded={menu.isOpen} aria-haspopup="menu" onClick={showAddMenu}><WelcomeIcon name="plus" size={14} />Add</button>
        <button type="button" className="desktop-project-button" disabled={!canUseFiles} onClick={() => fileInput.current?.click()}>
          <WelcomeIcon name="download" size={14} />Import</button>
        <button type="button" className="desktop-project-button" disabled={locked || !host || project?.busy} onClick={host?.onSave}>
          <WelcomeIcon name="save" size={14} />Save All</button>
        <input ref={fileInput} hidden type="file" multiple onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          if (canUseFiles && folderPath && files.length) void project.importAssetFiles(folderPath, files)
        }} />
      </div>
      <nav aria-label="Content Library location" className={styles.location}>
        <button type="button" className="desktop-project-button" aria-label="Previous folder" title="Previous folder" disabled={back === undefined}
          onClick={() => { if (back !== undefined) showFolder(navigation.entries[back], back) }}><WelcomeIcon name="arrow" size={14} style={{ transform: 'rotate(180deg)' }} /></button>
        <button type="button" className="desktop-project-button" aria-label="Next folder" title="Next folder" disabled={forward === undefined}
          onClick={() => { if (forward !== undefined) showFolder(navigation.entries[forward], forward) }}><WelcomeIcon name="arrow" size={14} /></button>
        <ol>{crumbs.map(crumb => <li key={crumb.id}>
          <button type="button" aria-current={crumb.id === folder.id ? 'location' : undefined} title={crumb.name}
            onClick={() => showFolder(crumb.id)}>{crumb.name}</button>
        </li>)}</ol>
      </nav>
      <div className={styles.filters}>
        <label className={styles.search}><WelcomeIcon name="search" size={14} />
          <input type="search" placeholder="Search assets" aria-label="Search library assets" value={query}
            onChange={event => setQuery(event.currentTarget.value)} onKeyDown={event => event.stopPropagation()} />
        </label>
        <select aria-label="Asset type filter" value={type} onChange={event => setType(event.currentTarget.value as typeof type)}>
          <option value="all">All types</option>
          {Object.entries(GAME_LIBRARY_KIND).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          <optgroup label="Media">
            {Object.entries(GAME_LIBRARY_ASSET_TYPES).map(([type, label]) => <option key={type} value={`media/${type}`}>{label}</option>)}
          </optgroup>
        </select>
      </div>
      <GameLibrarySettings settings={settings} onChange={setSettings} />
    </div>
    <div className={styles.browser} data-sources={settings.showSources}>
      {settings.showSources && <GameLibrarySources catalog={catalog} folder={folder.id} showEmpty={settings.showEmpty}
        expanded={expanded} onNavigate={showFolder} onExpand={id => setExpanded(previous => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })} />}
      <GameLibraryCards items={items} catalog={catalog} active={selected?.id} view={settings.view} thumbnailSize={settings.thumbnailSize}
        projectKey={project?.project?.key} onSelect={select} onOpen={open}
        getDragType={item => locked ? undefined : item.kind === 'composition' ? GAME_COMPOSITION_DRAG_TYPE
          : item.kind === 'definition' && onPlaceDefinition ? GAME_DEFINITION_DRAG_TYPE : undefined}
        empty={query || type !== 'all' ? 'No matching assets.' : 'This folder is empty.'} />
    </div>
    {selected && <div className={styles.toolbar} role="group" aria-label="Selected asset actions">
      {canOpen && <button type="button" className="desktop-project-button" disabled={locked} onClick={() => open(selected)}>Open source</button>}
      {placement && <button type="button" className="desktop-project-button" disabled={locked} onClick={() => onPlaceComposition(placement)}>Place in level</button>}
      {selected.kind === 'definition' && onPlaceDefinition && selected.sourceId && <button type="button" className="desktop-project-button"
        disabled={locked} onClick={() => { if (selected.sourceId) onPlaceDefinition(selected.sourceId) }}>Place in level</button>}
      {selected.path && project?.project && <button type="button" className="desktop-project-button" disabled={project.busy}
        onClick={() => { if (selected.path) project.reveal(selected.path) }}>Reveal in Finder</button>}
      <button type="button" className="desktop-project-button" aria-pressed={favorites.includes(selected.id)}
        onClick={() => toggleFavorite(selected)}>{favorites.includes(selected.id) ? 'Remove favorite' : 'Add to favorites'}</button>
    </div>}
    {project?.error && !folderRequest && <p role="alert" className={styles.empty}>{project.error}</p>}
    <details className={styles.section}>
      <summary><WelcomeIcon name="chevron" size={13} />Favorites</summary>
      {favoriteItems.length ? <ul className={styles.favorites}>
        {favoriteItems.map(item => <li key={item.id}>
          <button type="button" className={styles.sourceName} title={item.name} onClick={() => {
            showFolder(item.folder); setQuery(''); setType('all'); select(item)
          }}
            onDoubleClick={() => open(item)}><WelcomeIcon name={libraryIcon(item)} size={14} /><span>{item.name}</span></button>
        </li>)}
      </ul> : <p className={styles.empty}>No favorites yet.</p>}
    </details>
    {menu.state && !locked && <ContextMenu {...menu.state} autoFocus label="Add library content" items={addItems}
      onClose={() => { menu.close(); addTrigger.current?.focus({ preventScroll: true }) }} />}
    {folderRequest && project && <ProjectAssetFolderDialog
      request={{ kind: 'create', path: folderRequest, name: '' }} tree={[]} error={project.error}
      onClose={() => setFolderRequest(undefined)} onSubmit={project.changeAssetFolder} />}
    {sourceRequest && <ProjectSceneNameDialog kind={sourceRequest.kind} rename={false}
      initialName={sourceRequest.kind === 'game-level' ? `Level ${(source?.levels.length ?? 0) + 1}` : 'Object Definition'}
      onClose={() => setSourceRequest(undefined)} onSubmit={name => {
        if (locked) return 'Stop the preview before editing.'
        return sourceRequest.kind === 'game-level'
          ? onCreateLevel(name, sourceRequest.folder)
          : onCreateDefinition?.(name, sourceRequest.folder)
      }} />}
  </section>
}
