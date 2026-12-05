'use client'

import type { ComponentProps, DragEvent, ReactNode } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { useSavedViewportPreview } from '../viewportPreviews'
import { gameLibraryBreadcrumbs, gameLibraryItemType, type GameLibraryCatalog, type GameLibraryItem } from './gameLibraryCatalog'
import styles from './gameContentLibrary.module.css'

export type LibraryView = 'tiles' | 'list' | 'columns'
export interface LibraryViewSettings {
  view: LibraryView
  thumbnailSize: 'small' | 'medium' | 'large'
  showSources: boolean
  showFolders: boolean
  showEmpty: boolean
  recursive: boolean
  searchPaths: boolean
  searchTypes: boolean
}

export const libraryViewDefaults: LibraryViewSettings = {
  view: 'tiles', thumbnailSize: 'medium', showSources: true, showFolders: true,
  showEmpty: true, recursive: true, searchPaths: true, searchTypes: true,
}

/** Keep folder, level and source actions recognizable at every card size. */
export function libraryIcon(item: GameLibraryItem): ComponentProps<typeof WelcomeIcon>['name'] {
  if (item.previewMime) return 'image'
  if (item.kind === 'asset') {
    switch (item.asset?.type) {
      case 'image': case 'svg': case 'gif': case 'spriteSheet': return 'image'
      case 'video': return 'film'
      case 'audio': return 'audio'
      case 'font': return 'font'
      case 'model3d': return 'box'
      default: return 'assets'
    }
  }
  const icons = { folder: 'folder', level: 'grid', definition: 'box', prefab: 'layers', behavior: 'code', animation: 'film',
    'ui-screen': 'layers', 'setup-flow': 'layers', composition: 'image', 'motion-layer': 'layers', model: 'box', 'model-part': 'box', file: 'file',
    'missing-source': 'file', 'sprite-sheet': 'film', tileset: 'grid', 'tile-map': 'grid' } as const
  return icons[item.kind]
}

/** A cached capture and its native mirror share the gallery's lazy thumbnail
 * contract. A missing capture leaves the asset's type icon visible. */
export function GameLibraryThumbnail({ item, projectKey }: { item: GameLibraryItem; projectKey?: string }) {
  const saved = useSavedViewportPreview(item.preview ? undefined : projectKey, item.previewPath, false, item.previewMime)
  const url = item.preview ?? saved.url
  return <span className={styles.thumb} data-kind={item.kind} ref={saved.ref} aria-hidden="true">
    <WelcomeIcon name={libraryIcon(item)} size={23} />
    {url && <img key={url} src={url} alt="" loading="lazy" draggable={false} onError={event => { event.currentTarget.hidden = true }} />}
  </span>
}

/** Display the same items through native buttons for keyboard, pointer and
 * drag interactions. Enter opens a source while Space selects its card. */
export function GameLibraryCards({ items, view, thumbnailSize, catalog, projectKey, active, onSelect, onOpen, getDragType, getDragValue, empty }: {
  items: readonly GameLibraryItem[]
  view: LibraryView
  thumbnailSize: LibraryViewSettings['thumbnailSize']
  catalog: GameLibraryCatalog
  projectKey?: string
  active?: string
  onSelect(item: GameLibraryItem): void
  onOpen(item: GameLibraryItem, opener: HTMLButtonElement): void
  getDragType(item: GameLibraryItem): string | undefined
  getDragValue?(item: GameLibraryItem): string | undefined
  empty: ReactNode
}) {
  /** Send only the owning source identity to the Game viewport. */
  const drag = (event: DragEvent<HTMLButtonElement>, item: GameLibraryItem) => {
    const type = getDragType(item)
    const value = getDragValue?.(item) ?? item.sourceId
    if (!type || !value) return
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(type, value)
  }
  if (!items.length) return <p className={styles.empty}>{empty}</p>
  return <ul className={styles.cards} data-view={view} data-thumbnails={thumbnailSize} aria-label="Folder contents">
    {items.map(item => <li key={item.id}>
      <button type="button" data-library-item={item.id} aria-pressed={active === item.id}
        title={item.sourceLabel ? `${item.name} · ${item.sourceLabel}` : item.name} draggable={!!getDragType(item)}
        onClick={event => item.kind === 'folder' ? onOpen(item, event.currentTarget) : onSelect(item)} onDragStart={event => drag(event, item)}
        onDoubleClick={event => { if (item.kind !== 'folder') onOpen(item, event.currentTarget) }} onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); onOpen(item, event.currentTarget) }
        }}>
        <GameLibraryThumbnail item={item} projectKey={projectKey} />
        <span className={styles.cardName}>{item.name}</span>
        <span className={styles.cardRole}>{gameLibraryItemType(item)}</span>
        {item.sourceLabel ? <span className={styles.cardSource} title={item.sourceLabel}>{item.sourceLabel}</span>
          : view === 'columns' && <span className={styles.cardPath} title={item.path}>{item.path ?? gameLibraryBreadcrumbs(catalog, item.folder).map(node => node.name).join(' / ')}</span>}
      </button>
    </li>)}
  </ul>
}

/** The sources outline keeps disclosure and open-folder navigation separate.
 * Native buttons retain focus in both attached and detached docks. */
export function GameLibrarySources({ catalog, folder, expanded, showEmpty, onExpand, onNavigate }: {
  catalog: GameLibraryCatalog
  folder: string
  expanded: ReadonlySet<string>
  showEmpty: boolean
  onExpand(id: string): void
  onNavigate(id: string): void
}) {
  const children = new Map<string | undefined, string[]>()
  catalog.folders.forEach(item => {
    const siblings = children.get(item.parent) ?? []
    siblings.push(item.id)
    children.set(item.parent, siblings)
  })

  /** Render only disclosed rows and retain the selected branch when hiding
   * empty destinations so the current location is always discoverable. */
  const branch = (id: string, depth: number): ReactNode => {
    const node = catalog.folders.get(id)
    if (!node || (!showEmpty && node.parent && id !== folder && !catalog.contents.get(id)?.length)) return null
    const nested = children.get(id) ?? []
    const open = expanded.has(id)
    return <li key={id}>
      <div className={styles.sourceRow} style={{ paddingInlineStart: Math.min(depth, 3) * 5 }}>
        {nested.length > 0 && <button className={styles.disclosure} type="button" aria-expanded={open}
          aria-label={`${open ? 'Collapse' : 'Expand'} ${node.name}`} onClick={() => onExpand(id)}>
          <WelcomeIcon name="chevron" size={12} />
        </button>}
        <button className={styles.sourceName} type="button" title={node.name} aria-current={id === folder ? 'location' : undefined}
          onClick={() => onNavigate(id)}><WelcomeIcon name="folder" size={12} /><span>{node.name}</span></button>
      </div>
      {open && nested.length > 0 && <ul>{nested.map(child => branch(child, depth + 1))}</ul>}
    </li>
  }
  return <nav className={styles.sources} aria-label="Content Library sources">
    <ul>{(children.get(undefined) ?? []).map(id => branch(id, 0))}</ul>
  </nav>
}

const switches: readonly [Exclude<keyof LibraryViewSettings, 'view' | 'thumbnailSize'>, string][] = [
  ['showSources', 'Show sources'], ['showFolders', 'Show folder cards'], ['showEmpty', 'Show empty folders'],
  ['recursive', 'Search subfolders'], ['searchPaths', 'Search folder paths'], ['searchTypes', 'Search asset types'],
]

/** Apply the same display configuration to the tree, its results and search. */
export function GameLibrarySettings({ settings, onChange }: { settings: LibraryViewSettings; onChange(value: LibraryViewSettings): void }) {
  return <details className={styles.settings}>
    <summary><WelcomeIcon name="settings" size={14} /> Library settings</summary>
    <div className={styles.settingsBody}>
      <label>View <select value={settings.view} onChange={event => onChange({ ...settings, view: event.currentTarget.value as LibraryView })}>
        <option value="tiles">Tiles</option><option value="list">List</option><option value="columns">Columns</option>
      </select></label>
      <label>Thumbnail size <select value={settings.thumbnailSize} disabled={settings.view !== 'tiles'}
        onChange={event => onChange({ ...settings, thumbnailSize: event.currentTarget.value as LibraryViewSettings['thumbnailSize'] })}>
        <option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option>
      </select></label>
      {switches.map(([key, label]) => <label key={key}>
        <input type="checkbox" checked={settings[key]} onChange={event => onChange({ ...settings, [key]: event.currentTarget.checked })} />
        {label}
      </label>)}
    </div>
  </details>
}
