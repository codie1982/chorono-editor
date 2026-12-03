'use client'

import { useState } from 'react'
import { editGameComponents, type GameComponentEdit } from '@/lib/game/componentAuthoring'
import {
  GAME_COMPONENT_FIELDS, GAME_COMPONENT_FIELD_IDS, GAME_COMPONENT_TYPES, GAME_COMPONENT_TYPE_IDS, GAME_PLAYER_BOX_SIZE,
  gameComponentFieldValue, isGameComponentType, type GameComponentType,
} from '@/lib/game/componentRegistry'
import { resolveGameComponents } from '@/lib/game/project'
import type { EntityDefinition, GameComponent, GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { NumberField } from './GameInspectorInputs'
import type { GameCompositionOption, GameSourceEdit } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

/** Show one registered component in the selected source scope. Inherited
 * values stay visible alongside local differences and one-field reset. */
function RegisteredFields({ component, owned, shared, sparse, player, disabled, compositions, onOpenComposition, onChange }: {
  component: GameComponent & { type: GameComponentType }
  owned: boolean
  shared?: GameComponent
  sparse?: SceneEntity['componentFieldOverrides']
  player: boolean
  disabled: boolean
  compositions: readonly GameCompositionOption[]
  onOpenComposition(id: string): void
  onChange(label: string, edit: GameComponentEdit): void
}) {
  const meta = GAME_COMPONENT_TYPES[component.type]
  const compositionName = (value: string) => compositions.find(item => item.id === value)?.name ?? value
  return <fieldset className={styles.fields}>
    <legend>{meta.label}{!owned && ' · Inherited'}</legend>
    {GAME_COMPONENT_FIELD_IDS.map(key => {
      const field = GAME_COMPONENT_FIELDS[key]
      if (component.type !== field.role) return null
      const value = gameComponentFieldValue(component, key)
      const sharedValue = shared && gameComponentFieldValue(shared, key)
      const hasDifference = shared !== undefined && (owned ? value !== sharedValue : sparse?.some(patch => patch.field === key))
      const resetDefault = typeof sharedValue === 'number' ? sharedValue
        : field.kind === 'number' ? field.role === 'boxCollider2d' && player ? GAME_PLAYER_BOX_SIZE : field.defaultValue : undefined
      return <div key={key} className="grid gap-1">
        {key === 'visual2d.compositionId' && typeof value === 'string' &&
          <label className={styles.field}>
            <span>Composition</span>
            <select className={styles.input} disabled={disabled} value={value} onChange={event =>
              onChange('Set visual composition', { kind: 'field', patch: { field: key, value: event.currentTarget.value } })}>
              {!compositions.some(item => item.id === value) && <option value={value}>Missing composition</option>}
              {compositions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
        {key !== 'visual2d.compositionId' && field.kind === 'number' && typeof value === 'number' &&
          <NumberField label={field.label} unit={field.unit} disabled={disabled} value={value} resetValue={resetDefault}
            min={field.min} max={field.max} step={field.step} onChange={next => {
              const edit: GameComponentEdit = !owned && next === sharedValue ? { kind: 'reset', field: key }
                : { kind: 'field', patch: { field: key, value: next } }
              onChange(`Set ${field.label}`, edit)
            }} />}
        {hasDifference && (typeof sharedValue === 'string' || typeof sharedValue === 'number') &&
          <div className={styles.groupActions}>
            <small>Definition: {typeof sharedValue === 'string' ? compositionName(sharedValue) : sharedValue}</small>
            <button type="button" className="desktop-project-button" disabled={disabled} onClick={() => {
              const edit: GameComponentEdit = !owned ? { kind: 'reset', field: key }
                : key === 'visual2d.compositionId' && typeof sharedValue === 'string'
                  ? { kind: 'field', patch: { field: key, value: sharedValue } }
                  : key !== 'visual2d.compositionId' && typeof sharedValue === 'number'
                    ? { kind: 'field', patch: { field: key, value: sharedValue } } : { kind: 'reset', field: key }
              onChange('Reset field to definition', edit)
            }}>Reset {field.label} to definition</button>
          </div>}
      </div>
    })}
    {component.type === 'visual2d' && 'compositionId' in component &&
      <button type="button" className="desktop-project-button"
        disabled={disabled || !compositions.some(item => item.id === component.compositionId)}
        onClick={() => onOpenComposition(component.compositionId)}>Open composition</button>}
    {owned && <button type="button" className="desktop-project-button" disabled={disabled}
      onClick={() => onChange(shared ? 'Reset component override' : 'Remove component', { kind: 'remove', role: component.type })}>
      {shared ? `Reset ${meta.label} to definition` : `Remove ${meta.label}`}
    </button>}
  </fieldset>
}

/** Edit one scene instance or its shared definition using the same registry
 * and project command history. Play sessions have separate read-only scope. */
export function GameComponentWorkshop({ source, level, entity, disabled, compositions, onOpenComposition, onEdit }: {
  source: GameProjectSourceV1; level: Level; entity: SceneEntity; disabled: boolean
  compositions: readonly GameCompositionOption[]
  onOpenComposition(id: string): void
  onEdit: GameSourceEdit
}) {
  const definition = source.definitions.find(item => item.id === entity.definitionId)
  const [definitionScope, setDefinitionScope] = useState<string>()
  const shared = definition?.id === definitionScope ? definition : undefined
  const owned = shared?.components ?? entity.components
  const effective = shared?.components ?? resolveGameComponents(entity, definition)
  const roles = effective.map(component => component.type).filter(isGameComponentType)
  const [role, setRole] = useState<GameComponentType>()
  const [compositionId, setComposition] = useState('')
  const asset = compositions.find(item => item.id === compositionId) ?? compositions[0]
  const anotherPlayer = level.entities.some(item => item.id !== entity.id &&
    (item.components.some(component => component.type === 'player2d') || source.definitions
      .find(candidate => candidate.id === item.definitionId)?.components.some(component => component.type === 'player2d')))
  /** Explain availability in the authoring catalogue. The project command
   * rechecks the current role sets and every affected definition instance. */
  const unavailable = (candidate: GameComponentType) => {
    const conflict = GAME_COMPONENT_TYPES[candidate].conflicts.find(other => roles.includes(other))
    if (roles.includes(candidate)) return 'Already present'
    if (conflict) return `Conflicts with ${GAME_COMPONENT_TYPES[conflict].label}`
    if (candidate === 'visual2d' && !asset) return 'Requires a 2D composition'
    if (!shared && candidate === 'player2d' && anotherPlayer) return 'Level already has a player'
  }
  /** Pass one declarative component edit to the owning project command. */
  const change = (label: string, edit: GameComponentEdit) => {
    onEdit(label, current => {
      if (!current) throw new Error('The Game source is missing.')
      return editGameComponents(current, level.id, entity.id, edit, shared)
    })
  }
  const required = role && GAME_COMPONENT_TYPES[role].requires.filter(item => !roles.includes(item))
  const definitionName = (definition: EntityDefinition) => `${definition.name} · Revision ${definition.revision}`
  return <>
    <fieldset className={styles.fields}>
      <legend>Object workshop · {shared ? 'Object definition' : 'Scene instance'}</legend>
      {definition && <button type="button" className="desktop-project-button" disabled={disabled}
        onClick={() => { setDefinitionScope(shared ? undefined : definition.id); setRole(undefined) }}>
        {shared ? 'Back to scene instance' : 'Edit definition components'}
      </button>}
      {shared && <small>{definitionName(shared)}. Changes apply to linked instances.</small>}
      <label className={styles.field}>
        <span>Component to add</span>
        <select className={styles.input} disabled={disabled} value={role ?? ''} onChange={event => {
          const next = event.currentTarget.value
          setRole(isGameComponentType(next) ? next : undefined)
        }}>
          <option value="">Choose a component</option>
          {GAME_COMPONENT_TYPE_IDS.map(item => {
            const reason = unavailable(item)
            return <option key={item} value={item} disabled={!!reason}>
              {GAME_COMPONENT_TYPES[item].label}{reason ? ` · ${reason}` : ''}
            </option>
          })}
        </select>
      </label>
      {role === 'visual2d' && <label className={styles.field}>
        <span>Visual source</span>
        <select className={styles.input} disabled={disabled} value={asset?.id ?? ''}
          onChange={event => setComposition(event.currentTarget.value)}>
          {compositions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>}
      {!!required?.length && <small>Also adds {required.map(item => GAME_COMPONENT_TYPES[item].label).join(', ')}.</small>}
      <button type="button" className="desktop-project-button" disabled={disabled || !role || !!unavailable(role)}
        onClick={() => {
          if (!role) return
          change(`Add ${GAME_COMPONENT_TYPES[role].label}`, { kind: 'add', role, nextId: () => crypto.randomUUID(), compositionId: asset?.id })
          setRole(undefined)
        }}>Add component</button>
    </fieldset>
    {effective.map(component => component.type !== 'unknown' && isGameComponentType(component.type)
      ? <RegisteredFields key={component.id} component={component} owned={owned.some(item => item.id === component.id)}
        shared={shared ? undefined : definition?.components.find(item => item.type === component.type)}
        sparse={entity.componentFieldOverrides} player={roles.includes('player2d')} disabled={disabled}
        compositions={compositions} onOpenComposition={onOpenComposition} onChange={change} />
      : <p key={component.id} className={styles.empty}>Unsupported component: {component.type === 'unknown' ? component.typeId : component.type}</p>)}
  </>
}
