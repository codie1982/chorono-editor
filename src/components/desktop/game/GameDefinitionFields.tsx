'use client'

import { assignGameObjectDefinition } from '@/lib/game/componentAuthoring'
import type { EntityDefinition, GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { editGameLevel, type GameSourceEdit } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

/** Edit the link from an instance to shared component defaults. Definition
 * creation and rewiring are a single document command. */
export function GameDefinitionFields({ source, level, entity, disabled, onEdit }: {
  source: GameProjectSourceV1
  level: Level
  entity: SceneEntity
  disabled: boolean
  onEdit: GameSourceEdit
}) {
  const definition = source.definitions.find(item => item.id === entity.definitionId)
  /** Save the definition link after checking the candidate instance roles. */
  const assign = (definitionId: string) => onEdit('Set object definition', current => {
    if (!current) throw new Error('The Game source is missing.')
    return assignGameObjectDefinition(current, level.id, entity.id, definitionId || undefined)
  })
  const create = () => {
    const id = crypto.randomUUID()
    onEdit('Create object definition', current => {
      const live = current?.levels.find(item => item.id === level.id)?.entities.find(item => item.id === entity.id)
      if (!current || !live) throw new Error('The scene object is missing.')
      const definition: EntityDefinition = {
        id, name: live.name, revision: 1,
        components: live.components.map(component => ({ ...component, id: crypto.randomUUID() })),
      }
      const attached = editGameLevel(current, level.id, authored => ({
        ...authored, entities: authored.entities.map(item => item === live ? { ...item, definitionId: id, components: [] } : item),
      }))
      return { ...attached, definitions: [...current.definitions, definition] }
    })
  }
  return <fieldset className={styles.fields}>
    <legend>Object definition</legend>
    <label className={styles.field}>
      <span>Definition</span>
      <select className={styles.input} value={entity.definitionId ?? ''} disabled={disabled}
        onChange={event => assign(event.currentTarget.value)}>
        <option value="">Independent object</option>
        {entity.definitionId && !definition && <option value={entity.definitionId}>Missing definition</option>}
        {source.definitions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    {!definition && <button type="button" disabled={disabled || !entity.components.length}
      className="desktop-project-button" onClick={create}>Create definition from object</button>}
  </fieldset>
}
