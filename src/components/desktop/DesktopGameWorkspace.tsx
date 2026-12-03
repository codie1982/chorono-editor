'use client'

import { useCallback, useEffect, useMemo, useState, type ComponentProps } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { describeLevelIssues, reparentGameEntity, resolveLevelEntities } from '@/lib/game/project'
import { createGameLevelSession } from '@/lib/game/runtime/createGameLevelSession'
import type { GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { GameExplorer } from './game/GameExplorer'
import { GameDockLayout, type GameCreateAction, type useGameDock } from './game/GameDock'
import { GameInspector } from './game/GameInspector'
import { GamePreview } from './game/GamePreview'
import type { GameVisualRenderer } from './game/GameViewport'
import type { GamePreviewFactory } from './game/useGamePreview'
import { duplicateGameLevel, duplicateGameObject } from './game/cloneGameRecords'
import { addGameLevel, createGameEntity, createGameLevel, deleteGameEntity, deleteGameLevel, editGameLevel, validGameName,
  type GameCompositionOption, type GameEntityPreset, type GamePlacement, type GameSourceEdit } from './game/gameAuthoring'
import { ProjectSceneNameDialog } from './ProjectSceneNameDialog'
import styles from './game/gameWorkspace.module.css'

export interface DesktopGameWorkspaceProps {
  source?: GameProjectSourceV1
  dock: ReturnType<typeof useGameDock>
  activeLevelId?: string
  onSelectLevel(id: string): void
  onEdit: GameSourceEdit
  onUndo(): void
  onRedo(): void
  canUndo: boolean
  canRedo: boolean
  compositions: readonly GameCompositionOption[]
  onOpenComposition(id: string): void
  renderVisual?: GameVisualRenderer
  onPreviewActiveChange?(active: boolean): void
  onExport?(levelId: string): void
}

/** When a layout rebuild unmounts a preview, its local session stops and its
 * parent must release the editor's source lock in the same lifecycle.
 */
function ManagedGamePreview(props: ComponentProps<typeof GamePreview>) {
  const { onActiveChange } = props
  useEffect(() => () => onActiveChange(false), [onActiveChange])
  return <GamePreview {...props} />
}

/** Orchestrate desktop Game authoring. Source changes use editor commands; preview and selection are local. */
export function DesktopGameWorkspace({ source, dock, activeLevelId, onSelectLevel, onEdit, onUndo, onRedo, canUndo, canRedo,
  compositions, onOpenComposition, renderVisual, onPreviewActiveChange, onExport }: DesktopGameWorkspaceProps) {
  const level = source?.levels.find(item => item.id === activeLevelId) ?? source?.levels[0]
  const [selection, setSelection] = useState<{ levelId: string; entityId: string }>()
  const [locked, setLocked] = useState(false)
  const [initialNameOpen, setInitialNameOpen] = useState(false)
  const [shellPreset, setShellPreset] = useState<Exclude<GameCreateAction, 'level'>>()
  const selected = selection && level && selection.levelId === level.id ? level.entities.find(entity => entity.id === selection.entityId) : undefined
  const scene = useMemo(() => {
    if (!level || !source) return
    try { return resolveLevelEntities(source, level) } catch { return level }
  }, [level, source])
  const resolvedSelection = scene?.entities.find(entity => entity.id === selected?.id)
  const issues = useMemo(() => level && source ? describeLevelIssues(source, level,
    new Set(compositions.map(composition => composition.id))) : [], [level, source, compositions])
  useEffect(() => {
    dock.requestCreate.current = action => {
      if (action === 'level') setInitialNameOpen(true)
      else setShellPreset(action)
    }
    return () => { dock.requestCreate.current = null }
  }, [dock.requestCreate])

  /** Lock authoring during preview while preserving the separate editor and runtime histories. */
  const changePreview = useCallback((active: boolean) => {
    setLocked(active)
    onPreviewActiveChange?.(active)
  }, [onPreviewActiveChange])

  /** Create and select a new level with one editor command. */
  const createLevel = (name: string): string | undefined => {
    try {
      const created = createGameLevel(source?.levels.length ?? 0, name)
      if (onEdit('Create level', current => addGameLevel(current, created, level?.id)) === false) return 'The level could not be created.'
      setSelection(undefined)
      onSelectLevel(created.id)
    } catch (error) { return error instanceof Error ? error.message : String(error) }
  }

  if (!source || !level || !scene) return <section className={`${styles.workspace} ${styles.start}`} aria-label="Game workspace">
    <div className={styles.startContent}>
      <WelcomeIcon name="game" size={36} />
      <h1>Create a game level</h1>
      <p>Place a player, walls and a sensor, then test them in the viewport.</p>
      <button type="button" className="desktop-project-button desktop-primary" onClick={() => setInitialNameOpen(true)}>
        <WelcomeIcon name="plus" size={15} /> Create level
      </button>
    </div>
    {initialNameOpen && <ProjectSceneNameDialog kind="game-level" initialName="Level 1" rename={false}
      onClose={() => setInitialNameOpen(false)} onSubmit={createLevel} />}
  </section>

  /** Route an edit to the displayed level and preserve any unrelated source state. */
  const editLevel = (label: string, update: (level: Level) => Level) => !locked && onEdit(label, current => editGameLevel(current, level.id, update))

  /** Record a controlled selection against its level so stale selections cannot bleed between levels. */
  const select = (id?: string) => setSelection(id === undefined ? undefined : { levelId: level.id, entityId: id })

  /** Add any supported starter entity through the same command path as composition placement. */
  const add = (kind: GameEntityPreset, placement?: GamePlacement, name?: string): string | undefined => {
    if (locked) return 'Stop the preview before editing.'
    try {
      if (kind === 'player' && scene.entities.some(entity => entity.components.some(component => component.type === 'player2d'))) {
        return 'This level already has a player.'
      }
      const entity = createGameEntity(level, kind, placement, name)
      if (editLevel(`Add ${entity.name}`, current => ({ ...current, entities: [...current.entities, entity] })) === false) {
        return 'The object could not be added.'
      }
      select(entity.id)
    } catch (error) { return error instanceof Error ? error.message : String(error) }
  }

  /** Rename a level or an object without changing its stable identity. */
  const rename = ({ kind, id }: { kind: 'level' | 'object'; id: string }, value: string): string | undefined => {
    if (locked) return 'Stop the preview before editing.'
    try {
      const name = validGameName(value)
      const result = kind === 'level'
        ? onEdit('Rename level', current => editGameLevel(current, id, old => old.name === name ? old : { ...old, name }))
        : editLevel('Rename object', current => ({
          ...current, entities: current.entities.map(entity => entity.id === id ? { ...entity, name } : entity),
        }))
      if (result === false) return 'The name could not be changed.'
    } catch (error) { return error instanceof Error ? error.message : String(error) }
  }

  /** Delete one source record. Selection follows the nearest surviving level. */
  const remove = ({ kind, id }: { kind: 'level' | 'object'; id: string }) => {
    if (locked) return
    if (kind === 'object') {
      if (editLevel('Delete object', current => deleteGameEntity(current, id)) !== false && id === selected?.id) select()
      return
    }
    if (onEdit('Delete level', current => current ? deleteGameLevel(current, id) : source) !== false && level.id === id) {
      const next = source.levels.find(item => item.id !== id)
      if (next) onSelectLevel(next.id)
      select()
    }
  }

  /** Allocate and wire independent copies inside the current command. */
  const duplicate = ({ kind, id }: { kind: 'level' | 'object'; id: string }) => {
    if (locked) return
    let copiedId: string | undefined
    const result = onEdit(kind === 'level' ? 'Duplicate level' : 'Duplicate object', current => {
      if (!current) throw new Error('The game source is no longer available.')
      if (kind === 'level') {
        const copy = duplicateGameLevel(current, id)
        copiedId = copy.levelId
        return copy.source
      }
      const copy = duplicateGameObject(current, level.id, id)
      copiedId = copy.entityId
      return copy.source
    })
    if (result === false || !copiedId) return
    if (kind === 'object') select(copiedId)
    else { select(); onSelectLevel(copiedId) }
  }

  /** Refuse to start a runtime session if source references or supported geometry are invalid. */
  const prepare: GamePreviewFactory = (id, start) => createGameLevelSession(source, id, start)

  return <section className={styles.workspace} aria-label="Game workspace" onKeyDown={event => {
    if (event.defaultPrevented || event.altKey || (!event.metaKey && !event.ctrlKey) || event.key.toLowerCase() !== 'z') return
    const target = event.target as Node
    if (target.nodeType === 1 && (target as Element).closest('input,textarea,select,[contenteditable="true"]')) return
    event.preventDefault()
    event.stopPropagation()
    if (!locked && (event.shiftKey ? canRedo : canUndo)) (event.shiftKey ? onRedo : onUndo)()
  }}>
    <GameDockLayout dock={dock}
      explorer={<GameExplorer level={level} levels={source.levels} selected={selected} locked={locked} compositions={compositions}
        playerId={scene.entities.find(entity => entity.components.some(component => component.type === 'player2d'))?.id}
        hasPlayer={scene.entities.some(entity => entity.components.some(component => component.type === 'player2d'))}
        canUndo={canUndo} canRedo={canRedo} onUndo={onUndo} onRedo={onRedo} onCreateLevel={createLevel}
        onSelectLevel={id => { select(); onSelectLevel(id) }} onSelect={select} onAdd={add} onDelete={remove} onDuplicate={duplicate}
        onRename={rename} onCreateObject={name => add('empty', undefined, name)}
        onReparent={(entityId, parentId) => {
          if (editLevel('Reparent object', current => reparentGameEntity(current, entityId, parentId)) !== false) select(entityId)
        }} />}
      viewport={<ManagedGamePreview key={level.id} level={scene} levels={source.levels} prepare={prepare} onActiveChange={changePreview} selectedId={selected?.id}
        compositions={compositions} renderVisual={renderVisual} issues={issues} onSelect={select} onPlaceVisual={add}
        onExport={onExport && (() => onExport(level.id))} />}
      inspector={<GameInspector source={source} level={level} entity={selected} resolvedEntity={resolvedSelection}
        disabled={locked} compositions={compositions} onOpenComposition={onOpenComposition} onEdit={onEdit}
        onEditLevel={editLevel} onEditEntity={(id, label, update) => editLevel(label, current => ({ ...current,
          entities: current.entities.map(entity => entity.id === id ? update(entity) : entity),
        }))} />} />
    {initialNameOpen && <ProjectSceneNameDialog kind="game-level" initialName={`Level ${source.levels.length + 1}`} rename={false}
      onClose={() => setInitialNameOpen(false)} onSubmit={createLevel} />}
    {shellPreset && <ProjectSceneNameDialog kind="game-object"
      initialName={shellPreset === 'empty' ? 'Object' : shellPreset[0].toUpperCase() + shellPreset.slice(1)} rename={false}
      onClose={() => setShellPreset(undefined)} onSubmit={name => add(shellPreset, undefined, name)} />}
  </section>
}
