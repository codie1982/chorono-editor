'use client'

import { GAME_TRANSFORM_FIELDS, GAME_TRANSFORM_FIELD_IDS } from '@/lib/game/componentRegistry'
import { reparentGameEntity } from '@/lib/game/project'
import type { GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { GameBehaviorFields } from './GameBehaviorFields'
import { GameDefinitionFields } from './GameDefinitionFields'
import { GameComponentWorkshop } from './GameComponentWorkshop'
import { NameField, NumberField } from './GameInspectorInputs'
import { GameLevelDetails } from './GameLevelDetails'
import { GameSceneModuleFields } from './GameSceneModuleFields'
import { GameVariantFields } from './GameVariantFields'
import { GAME_LEVEL_SIZE, type GameCompositionOption, type GameSourceEdit } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

/** Edit the level itself when nothing is selected, or the selected entity and its source components. */
export function GameInspector({ source, level, entity, resolvedEntity, disabled, compositions, onOpenComposition, onEdit, onEditLevel, onEditEntity }: {
  source: GameProjectSourceV1; level: Level; entity?: SceneEntity; resolvedEntity?: SceneEntity
  disabled: boolean; compositions: readonly GameCompositionOption[]
  onOpenComposition(id: string): void
  onEdit: GameSourceEdit
  onEditLevel(label: string, edit: (level: Level) => Level): void
  onEditEntity(id: string, label: string, edit: (entity: SceneEntity) => SceneEntity): void
}) {
  if (!entity) return <aside className={`${styles.dock} ${styles.inspector}`} aria-label="Inspector">
    <h2 className={styles.dockTitle}>Inspector <small>Level source</small></h2>
    <div className={styles.dockContent} key={level.id}>
      <fieldset className={styles.fields}>
        <legend>Level</legend>
        <NameField label="Level name" disabled={disabled} value={level.name} onChange={name => onEditLevel('Rename level', current => ({ ...current, name }))} />
        <NumberField label="Level width" disabled={disabled} value={level.width} min={1} resetValue={GAME_LEVEL_SIZE.width}
          onChange={width => onEditLevel('Set level width', current => ({ ...current, width }))} />
        <NumberField label="Level height" disabled={disabled} value={level.height} min={1} resetValue={GAME_LEVEL_SIZE.height}
          onChange={height => onEditLevel('Set level height', current => ({ ...current, height }))} />
        <NumberField label="Starting health" disabled={disabled} value={level.initialHealth ?? 100} min={0} max={100} resetValue={100}
          onChange={initialHealth => onEditLevel('Set starting health', current => ({ ...current, initialHealth }))} />
      </fieldset>
      <GameLevelDetails source={source} level={level} disabled={disabled} onEdit={onEdit} onEditLevel={onEditLevel} />
      <GameSceneModuleFields source={source} level={level} compositions={compositions} disabled={disabled} onEdit={onEdit} />
      <GameVariantFields source={source} level={level} compositions={compositions} disabled={disabled} onEdit={onEdit} />
    </div>
  </aside>

  /** Exclude descendants from the parent choices. Shared source validation still checks all changes. */
  const isValidParent = (candidate: SceneEntity) => {
    const ancestry = new Set([entity.id])
    let current: SceneEntity | undefined = candidate
    while (current) {
      if (ancestry.has(current.id)) return false
      ancestry.add(current.id)
      current = level.entities.find(item => item.id === current?.parentId)
    }
    return true
  }
  /** Patch one local transform field so other authored fields survive simultaneous selection changes. */
  const changeTransform = (field: keyof SceneEntity['transform'], value: number) => {
    onEditEntity(entity.id, `Set ${field}`, current => ({ ...current, transform: { ...current.transform, [field]: value } }))
  }

  return <aside className={`${styles.dock} ${styles.inspector}`} aria-label="Inspector">
    <h2 className={styles.dockTitle}>Inspector <small>Scene instance</small></h2>
    <div className={styles.dockContent} key={entity.id}>
      <fieldset className={styles.fields}>
        <legend>Scene object · Transform 2D</legend>
        <NameField label="Object name" disabled={disabled} value={entity.name}
          onChange={name => onEditEntity(entity.id, 'Rename object', current => ({ ...current, name }))} />
        <label className={styles.field}>
          <span>Parent</span>
          <select className={styles.input} value={entity.parentId ?? ''} disabled={disabled} onChange={event => {
            const parentId = event.currentTarget.value || undefined
            onEditLevel('Reparent object', current => reparentGameEntity(current, entity.id, parentId))
          }}>
            <option value="">Level</option>
            {entity.parentId && !level.entities.some(item => item.id === entity.parentId) && <option value={entity.parentId}>Missing parent</option>}
            {level.entities.filter(isValidParent).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {GAME_TRANSFORM_FIELD_IDS.map(field => {
          const spec = GAME_TRANSFORM_FIELDS[field]
          return <NumberField key={field} label={spec.label} unit={spec.unit} disabled={disabled} value={entity.transform[field]}
            min={spec.min} max={spec.max} step={spec.step} resetValue={spec.defaultValue} onChange={value => changeTransform(field, value)} />
        })}
      </fieldset>
      <GameDefinitionFields source={source} level={level} entity={entity} disabled={disabled} onEdit={onEdit} />
      <GameSceneModuleFields source={source} level={level} entity={entity} compositions={compositions} disabled={disabled} onEdit={onEdit} />
      <GameComponentWorkshop source={source} level={level} entity={entity} disabled={disabled} compositions={compositions}
        onOpenComposition={onOpenComposition} onEdit={onEdit} />
      <GameBehaviorFields source={source} level={level} entity={entity} resolvedEntity={resolvedEntity ?? entity}
        disabled={disabled} onEdit={onEdit} />
    </div>
  </aside>
}
