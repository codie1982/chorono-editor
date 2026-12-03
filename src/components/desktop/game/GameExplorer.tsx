'use client'

import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react'
import ContextMenu, { useContextMenu, type MenuItem } from '@/components/ui/ContextMenu'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import type { GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { ProjectSceneNameDialog } from '../ProjectSceneNameDialog'
import { GameContentLibrary, type GameLibraryHost } from './GameContentLibrary'
import { GAME_ENTITY_DRAG_TYPE, type GameCompositionOption, type GameEntityPreset } from './gameAuthoring'
import libraryStyles from './gameContentLibrary.module.css'
import styles from './gameWorkspace.module.css'

type RowTarget = { kind: 'level' | 'object'; id: string; name: string }
type NameAction = RowTarget | { kind: 'level' | 'object' | 'definition'; name: string; folder?: string; id?: never }
const nameDialogKinds = { level: 'game-level', object: 'game-object', definition: 'game-definition' } as const

interface GameExplorerProps {
  levels: readonly Level[]
  level: Level
  selected?: SceneEntity
  locked: boolean
  hasPlayer: boolean
  playerId?: string
  compositions: readonly GameCompositionOption[]
  source?: GameProjectSourceV1
  library?: GameLibraryHost
  canUndo: boolean
  canRedo: boolean
  onCreateLevel(name: string, folder?: string): string | undefined
  onCreateDefinition?(name: string, folder?: string): string | undefined
  onOpenDefinition?(id: string): void
  onPlaceDefinition?(id: string): void
  onRename(target: RowTarget, name: string): string | undefined
  onCreateObject(name: string): string | undefined
  onSelectLevel(id: string): void
  onSelect(id?: string): void
  onAdd(kind: GameEntityPreset): void
  onDuplicate(target: RowTarget): void
  onDelete(target: RowTarget): void
  onReparent(id: string, parentId?: string): void
  onUndo(): void
  onRedo(): void
}

/** Flatten the attachment forest for keyboard traversal while retaining its
 * visible hierarchy. A missing parent remains a visible, repairable row.
 */
function placedRows(entities: readonly SceneEntity[]) {
  const ids = new Set(entities.map(entity => entity.id))
  const byParent = new Map<string | undefined, SceneEntity[]>()
  for (const entity of entities) {
    const parent = entity.parentId && ids.has(entity.parentId) ? entity.parentId : undefined
    const siblings = byParent.get(parent) ?? []
    siblings.push(entity)
    byParent.set(parent, siblings)
  }
  const rows: Array<{ entity: SceneEntity; depth: number }> = [], visited = new Set<string>()
  const append = (entity: SceneEntity, depth: number) => {
    if (visited.has(entity.id)) return
    visited.add(entity.id)
    rows.push({ entity, depth })
    for (const child of byParent.get(entity.id) ?? []) append(child, depth + 1)
  }
  for (const root of byParent.get(undefined) ?? []) append(root, 0)
  for (const entity of entities) append(entity, 0)
  return rows
}

/** Select named levels and source objects. Buttons, keyboard shortcuts and the
 * context menu use the same command callbacks when docked or detached.
 */
export function GameExplorer({ levels, level, selected, locked, hasPlayer, playerId, compositions, source, library, canUndo, canRedo,
  onCreateLevel, onCreateDefinition, onOpenDefinition, onPlaceDefinition, onRename, onCreateObject, onSelectLevel, onSelect,
  onAdd, onDuplicate, onDelete, onReparent, onUndo, onRedo }: GameExplorerProps) {
  const rows = useMemo(() => placedRows(level.entities), [level.entities])
  const [nameAction, setNameAction] = useState<NameAction>()
  const [target, setTarget] = useState<RowTarget>()
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const menu = useContextMenu()
  const activeLevel: RowTarget = { kind: 'level', id: level.id, name: level.name }
  const activeObject: RowTarget | undefined = selected && { kind: 'object', id: selected.id, name: selected.name }
  const noDuplicate = (item: RowTarget) => item.kind === 'object' && item.id === playerId
  const rename = (item: RowTarget) => setNameAction(item)
  const closeMenu = () => { menu.close(); returnFocus.current?.focus({ preventScroll: true }) }

  /** Dispatch the row's edit command without depending on a previous selection. */
  const rowKey = (event: KeyboardEvent<HTMLButtonElement>, item: RowTarget) => {
    const key = event.key
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      const list = event.currentTarget.closest('ul')
      const controls = Array.from(list?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      controls[controls.indexOf(event.currentTarget) + (key === 'ArrowDown' ? 1 : -1)]?.focus()
    } else if (key === 'F2') rename(item)
    else if (key === 'Delete') onDelete(item)
    else if ((event.metaKey || event.ctrlKey) && key.toLowerCase() === 'd') {
      if (!noDuplicate(item)) onDuplicate(item)
    } else if (key === 'ContextMenu' || (key === 'F10' && event.shiftKey)) {
      returnFocus.current = event.currentTarget
      const bounds = event.currentTarget.getBoundingClientRect()
      setTarget(item)
      menu.open({ clientX: bounds.left, clientY: bounds.bottom })
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  /** Move an attached row only within the current level. The command validates
   * cycles, singular poses and shear before committing transformed coordinates.
   */
  const dropObject = (event: DragEvent, parentId?: string) => {
    if (locked || !event.dataTransfer.types.includes(GAME_ENTITY_DRAG_TYPE)) return
    event.preventDefault()
    event.stopPropagation()
    const [levelId, entityId] = event.dataTransfer.getData(GAME_ENTITY_DRAG_TYPE).split('/')
    if (levelId === level.id && entityId && entityId !== parentId) onReparent(entityId, parentId)
  }
  const allowObjectDrop = (event: DragEvent) => {
    if (locked || !event.dataTransfer.types.includes(GAME_ENTITY_DRAG_TYPE)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'move'
  }

  /** Keep keyboard and mouse context menus scoped to the row's owner document. */
  const openMenu = (event: React.MouseEvent<HTMLButtonElement>, item: RowTarget) => {
    returnFocus.current = event.currentTarget
    setTarget(item)
    menu.open(event)
  }

  const actions: MenuItem[] = target ? [
    { kind: 'action', label: 'Add empty object', onSelect: () => setNameAction({ kind: 'object', name: 'Object' }) },
    { kind: 'action', label: 'Rename', shortcut: 'F2', onSelect: () => rename(target) },
    { kind: 'action', label: 'Duplicate', shortcut: '⌘D', disabled: noDuplicate(target), onSelect: () => onDuplicate(target) },
    ...(target.kind === 'object' && level.entities.find(entity => entity.id === target.id)?.parentId
      ? [{ kind: 'action' as const, label: 'Move to level root', onSelect: () => onReparent(target.id) }] : []),
    { kind: 'action', label: 'Delete', shortcut: 'Del', onSelect: () => onDelete(target) },
  ] : []
  return <aside className={`${styles.dock} ${styles.explorer}`} aria-label="Game explorer">
    <div className={styles.dockContent}>
      <details className={libraryStyles.section} aria-label="Levels" open>
        <summary><WelcomeIcon name="chevron" size={13} />Levels</summary>
        <div className={`${styles.explorerGroup} ${libraryStyles.groupBody}`}>
          <div className={styles.groupActions}>
            <button type="button" className="desktop-project-button" aria-label="Create level" title="Create level"
              disabled={locked} onClick={() => setNameAction({ kind: 'level', name: `Level ${levels.length + 1}` })}>Create level</button>
          </div>
          <ul className={styles.list}>
            {levels.map(item => {
              const row: RowTarget = { ...item, kind: 'level' }
              return <li key={item.id}><button type="button" aria-pressed={item.id === level.id} title={item.name} className={styles.row}
                disabled={locked} onClick={() => onSelectLevel(item.id)} onKeyDown={event => rowKey(event, row)}
                onContextMenu={event => openMenu(event, row)}><WelcomeIcon name="grid" size={14} /><span>{item.name}</span></button></li>
            })}
          </ul>
          <div className={styles.groupActions}>
            <button type="button" className="desktop-project-button" disabled={locked} onClick={() => rename(activeLevel)}>Rename level</button>
            <button type="button" className="desktop-project-button" disabled={locked} onClick={() => onDuplicate(activeLevel)}>Duplicate level</button>
            <button type="button" className="desktop-project-button" disabled={locked} onClick={() => onDelete(activeLevel)}>Delete level</button>
          </div>
        </div>
      </details>
      <details className={libraryStyles.section} aria-label="Scene objects" open>
        <summary><WelcomeIcon name="chevron" size={13} />Scene objects</summary>
        <div className={`${styles.explorerGroup} ${libraryStyles.groupBody}`}>
          <div className={styles.groupActions}>
            <button type="button" className="desktop-project-button" disabled={locked}
              onClick={() => setNameAction({ kind: 'object', name: 'Object' })}>Add empty object</button>
            <button type="button" className="desktop-project-button" disabled={locked || hasPlayer} onClick={() => onAdd('player')}>Add player</button>
            <button type="button" className="desktop-project-button" disabled={locked} onClick={() => onAdd('wall')}>Add wall</button>
            <button type="button" className="desktop-project-button" disabled={locked} onClick={() => onAdd('sensor')}>Add sensor</button>
          </div>
          <button type="button" className={styles.row} aria-pressed={!selected} disabled={locked}
            onClick={() => onSelect()} onDragOver={allowObjectDrop} onDrop={event => dropObject(event)}>
            <WelcomeIcon name="layers" size={14} /><span>Level properties</span>
          </button>
          <ul className={styles.list}>
            {rows.map(({ entity, depth }) => {
              const row: RowTarget = { ...entity, kind: 'object' }
              return <li key={entity.id}><button type="button" aria-pressed={entity.id === selected?.id} title={entity.name}
                className={styles.row} style={{ paddingInlineStart: 6 + Math.min(depth, 8) * 10 }}
                disabled={locked} draggable={!locked} onClick={() => onSelect(entity.id)} onKeyDown={event => rowKey(event, row)}
                onContextMenu={event => openMenu(event, row)} onDragStart={event => {
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData(GAME_ENTITY_DRAG_TYPE, `${level.id}/${entity.id}`)
                }} onDragOver={allowObjectDrop} onDrop={event => dropObject(event, entity.id)}>
                <WelcomeIcon name="box" size={14} /><span>{entity.name}</span>
              </button></li>
            })}
          </ul>
          {activeObject && <div className={styles.groupActions}>
            <button type="button" className="desktop-project-button" disabled={locked} onClick={() => rename(activeObject)}>Rename object</button>
            <button type="button" className="desktop-project-button" disabled={locked || noDuplicate(activeObject)} onClick={() => onDuplicate(activeObject)}>Duplicate</button>
            <button type="button" className="desktop-project-button" disabled={locked} onClick={() => onDelete(activeObject)}>Delete</button>
          </div>}
        </div>
      </details>
      <GameContentLibrary key={library?.project.project?.id ?? source?.games[0]?.id} source={source} host={library}
        compositions={compositions} locked={locked} onOpenLevel={onSelectLevel} onPlaceComposition={onAdd}
        onOpenDefinition={onOpenDefinition} onPlaceDefinition={onPlaceDefinition}
        onCreateLevel={folder => setNameAction({ kind: 'level', name: `Level ${levels.length + 1}`, folder })}
        onCreateDefinition={onCreateDefinition ? folder => setNameAction({ kind: 'definition', name: 'Object Definition', folder }) : undefined} />
    </div>
    <footer className={styles.explorerHistory} aria-label="Game edit history">
      <button type="button" className="desktop-project-button" disabled={locked || !canUndo} onClick={onUndo}>Undo</button>
      <button type="button" className="desktop-project-button" disabled={locked || !canRedo} onClick={onRedo}>Redo</button>
    </footer>
    {menu.state && !locked && <ContextMenu {...menu.state} autoFocus label="Game Explorer actions" items={actions} onClose={closeMenu} />}
    {nameAction && <ProjectSceneNameDialog kind={nameDialogKinds[nameAction.kind]}
      initialName={nameAction.name} rename={!!nameAction.id} onClose={() => setNameAction(undefined)} onSubmit={name => {
        if (locked) return 'Stop the preview before editing.'
        if (nameAction.id !== undefined) return onRename(nameAction, name)
        if (nameAction.kind === 'level') return onCreateLevel(name, nameAction.folder)
        if (nameAction.kind === 'definition') return onCreateDefinition?.(name, nameAction.folder)
        return onCreateObject(name)
      }} />}
  </aside>
}
