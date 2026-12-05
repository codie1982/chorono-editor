'use client'

import { assignGameObjectDefinition, createGameDefinitionFromObject, unpackGameObjectDefinition } from '@/lib/game/componentAuthoring'
import type { GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import type { GameSourceEdit } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

/** Edit the link from an instance to shared component defaults. Definition
 * creation and rewiring are a single document command. */
export function GameDefinitionFields({ source, level, entity, disabled, onEdit, onOpenDefinition }: {
  source: GameProjectSourceV1
  level: Level
  entity: SceneEntity
  disabled: boolean
  onEdit: GameSourceEdit
  onOpenDefinition(id: string): void
}) {
  const definition = source.definitions.find(item => item.id === entity.definitionId)
  if (entity.assemblyMember) {
    const owner = level.entities.find(item => item.id === entity.assemblyMember?.rootId)
    const shared = source.definitions.find(item => item.id === owner?.definitionId)
    return <fieldset className={styles.fields}>
      <legend>Assembly source</legend>
      <dl className={styles.sourceDetails}>
        <dt>Definition</dt><dd>{shared?.name ?? 'Missing definition'}</dd>
        <dt>Scene root</dt><dd>{owner?.name ?? 'Missing root'}</dd>
      </dl>
      {shared && <button type="button" className="desktop-project-button" disabled={disabled}
        onClick={() => onOpenDefinition(shared.id)}>Open assembly definition</button>}
    </fieldset>
  }
  /** Save the definition link after checking the candidate instance roles. */
  const assign = (definitionId: string) => onEdit('Set object definition', current => {
    if (!current) throw new Error('The Game source is missing.')
    return assignGameObjectDefinition(current, level.id, entity.id, definitionId || undefined)
  })
  /** Promote local components and open the newly authored source in the Inspector. */
  const create = () => {
    const id = crypto.randomUUID()
    const result = onEdit('Create object definition', current => {
      if (!current) throw new Error('The Game source is missing.')
      return createGameDefinitionFromObject(current, level.id, entity.id, id, () => crypto.randomUUID())
    })
    if (result !== false) onOpenDefinition(id)
  }
  return <fieldset className={styles.fields}>
    <legend>Object definition</legend>
    <label className={styles.field}>
      <span>Definition</span>
      <select className={styles.input} value={entity.definitionId ?? ''} disabled={disabled || !!definition?.assembly}
        title={definition?.assembly ? 'Unpack this assembly before assigning another source.' : undefined}
        onChange={event => assign(event.currentTarget.value)}>
        <option value="">Independent object</option>
        {entity.definitionId && !definition && <option value={entity.definitionId}>Missing definition</option>}
        {source.definitions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    {definition ? <>
      <button type="button" className="desktop-project-button" disabled={disabled} onClick={() =>
        onEdit('Unpack object definition', current => {
          if (!current) throw new Error('The Game source is missing.')
          return unpackGameObjectDefinition(current, level.id, entity.id, definition, () => crypto.randomUUID())
        })}>Unpack</button>
      <small className={styles.empty}>{definition.assembly
        ? 'Keep the current member hierarchy and values as local Actors.' : 'Keep current component values as local settings.'}</small>
    </> : <button type="button" disabled={disabled}
      className="desktop-project-button" onClick={create}>Create definition from object</button>}
  </fieldset>
}
