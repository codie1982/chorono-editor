'use client'

import type { GameProjectSourceV1, Level } from '@/lib/game/types'
import { setGameLevelPhysics } from '@/lib/game/setup/gameSettings'
import { NameField, NumberField } from './GameInspectorInputs'
import { GamePhysicsFields } from './GameSetupFields'
import { deleteGameSpawn, type GameSourceEdit } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

type Exit = Level['exits'][number]
type Spawn = Level['spawns'][number]

/** Edit level-owned spawn and exit records using their persistent IDs. When a
 * spawn is selected, show its fields in the dedicated Inspector context. Missing
 * links remain visible for repair while every edit goes through project Undo.
 */
export function GameLevelDetails({ source, level, disabled, spawnSelectedId, onEditLevel }: {
  source: GameProjectSourceV1
  level: Level
  disabled: boolean
  spawnSelectedId?: string
  onEdit: GameSourceEdit
  onEditLevel(label: string, edit: (level: Level) => Level): void
}) {
  const destinations = source.levels.filter(candidate => candidate.spawns.length > 0)
  const firstDestination = destinations[0]
  const firstOwner = level.entities.find(entity => entity.components.some(component => component.type === 'trigger2d')) ?? level.entities[0]

  /** Change one spawn while keeping incoming exit references stable. */
  const editSpawn = (id: string, change: Partial<Pick<Spawn, 'name' | 'x' | 'y'>>) => {
    onEditLevel('Edit spawn point', current => ({
      ...current, spawns: current.spawns.map(spawn => spawn.id === id ? { ...spawn, ...change } : spawn),
    }))
  }

  /** Use the same saved fields in the Level and single-spawn contexts. */
  const spawnFields = (spawn: Spawn) => <fieldset key={spawn.id} className={styles.fields} data-game-spawn-fields={spawn.id}>
    <legend>Spawn · {spawn.name}</legend>
    <NameField label="Spawn name" disabled={disabled} value={spawn.name} onChange={name => editSpawn(spawn.id, { name })} />
    <NumberField label="Spawn X" unit="design units" disabled={disabled} value={spawn.x} min={0} max={level.width}
      onChange={x => editSpawn(spawn.id, { x })} />
    <NumberField label="Spawn Y" unit="design units" disabled={disabled} value={spawn.y} min={0} max={level.height}
      onChange={y => editSpawn(spawn.id, { y })} />
    <button type="button" className="desktop-project-button" disabled={disabled}
      aria-label={`Delete spawn ${spawn.name}`} onClick={() => onEditLevel('Delete spawn point', current => deleteGameSpawn(current, spawn.id))}>Delete spawn</button>
  </fieldset>

  /** Update the destination pair or ownership of one exit in a single edit. */
  const editExit = (id: string, change: Partial<Pick<Exit, 'entityId' | 'levelId' | 'spawnId'>>) => {
    onEditLevel('Edit level exit', current => ({
      ...current, exits: current.exits.map(exit => exit.id === id ? { ...exit, ...change } : exit),
    }))
  }

  const selectedSpawn = spawnSelectedId && level.spawns.find(spawn => spawn.id === spawnSelectedId)
  if (selectedSpawn) return spawnFields(selectedSpawn)
  return <>
    <fieldset className={styles.fields}>
      <legend>Physics &amp; Collision</legend>
      <GamePhysicsFields physics2d={level.physics2d} disabled={disabled}
        onChange={physics2d => onEditLevel('Update level physics', current => setGameLevelPhysics(current, physics2d))} />
    </fieldset>
    {level.spawns.map(spawnFields)}
    {level.exits.map(exit => {
      const destination = source.levels.find(candidate => candidate.id === exit.levelId)
      const owner = level.entities.find(entity => entity.id === exit.entityId)
      const bound = level.behaviors?.some(binding => binding.exitId === exit.id)
      const configured = destination?.spawns.some(spawn => spawn.id === exit.spawnId)
      return <fieldset key={exit.id} className={styles.fields}>
        <legend>Exit · {owner?.name ?? 'Missing object'}</legend>
        <label className={styles.field}><span>Exit object</span>
          <select className={styles.input} value={exit.entityId} disabled={disabled || bound}
            onChange={event => editExit(exit.id, { entityId: event.currentTarget.value })}>
            {!owner && <option value={exit.entityId} disabled>Missing object</option>}
            {level.entities.map(entity => <option key={entity.id} value={entity.id}>{entity.name}</option>)}
          </select>
        </label>
        <label className={styles.field}><span>Destination level</span>
          <select className={styles.input} value={exit.levelId} disabled={disabled} onChange={event => {
            const next = destinations.find(item => item.id === event.currentTarget.value)
            if (next) editExit(exit.id, { levelId: next.id, spawnId: next.spawns[0].id })
          }}>
            {!destinations.some(item => item.id === exit.levelId) && <option value={exit.levelId} disabled>
              {destination ? `${destination.name} · no spawns` : 'Missing destination'}
            </option>}
            {destinations.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={styles.field}><span>Destination spawn</span>
          <select className={styles.input} value={exit.spawnId} disabled={disabled || !destination?.spawns.length}
            onChange={event => editExit(exit.id, { spawnId: event.currentTarget.value })}>
            {!configured && <option value={exit.spawnId} disabled>Missing spawn</option>}
            {destination?.spawns.map(spawn => <option key={spawn.id} value={spawn.id}>{spawn.name}</option>)}
          </select>
        </label>
        <button type="button" className="desktop-project-button" disabled={disabled} onClick={() => onEditLevel('Delete level exit', current => ({
          ...current,
          exits: current.exits.filter(item => item.id !== exit.id),
          behaviors: current.behaviors?.map(binding => binding.exitId === exit.id ? { ...binding, exitId: undefined } : binding),
        }))}>Delete exit</button>
      </fieldset>
    })}
    <div className={`${styles.groupActions} ${styles.levelDetailsActions}`}>
      <button type="button" className="desktop-project-button" disabled={disabled} onClick={() => {
        const id = crypto.randomUUID()
        onEditLevel('Add spawn point', current => ({ ...current, spawns: [...current.spawns,
          { id, name: `Spawn ${current.spawns.length + 1}`, x: current.width / 2, y: current.height / 2 }],
        }))
      }}>Add spawn point</button>
      <button type="button" className="desktop-project-button" disabled={disabled || !firstOwner || !firstDestination} onClick={() => {
        if (!firstOwner || !firstDestination) return
        const exit = { id: crypto.randomUUID(), entityId: firstOwner.id, levelId: firstDestination.id, spawnId: firstDestination.spawns[0].id }
        onEditLevel('Add level exit', current => ({ ...current, exits: [...current.exits, exit] }))
      }}>Add exit</button>
    </div>
  </>
}
