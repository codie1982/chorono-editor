'use client'

import { useId } from 'react'
import type { GameComponentEdit } from '@/lib/game/componentAuthoring'
import {
  GAME_COMPONENT_FIELDS, GAME_COMPONENT_FIELD_IDS, GAME_COMPONENT_TYPES, GAME_PLAYER_BOX_SIZE,
  GAME_SHAPE_2D_KIND_LABELS, gameComponentFieldValue, gameShape2DDefaults, isGameShape2DKind,
  makeGameComponentFieldOverride, type GameComponentType,
} from '@/lib/game/componentRegistry'
import type { GameComponent, GameComponentField, GameComponentFieldOverride, SceneEntity } from '@/lib/game/types'
import { NumberField } from './GameInspectorInputs'
import { GameShapeFieldInput } from './GameShapeFieldInput'
import type { GameCompositionOption } from './gameAuthoring'
import styles from './gameComponentWorkshop.module.css'
import workspaceStyles from './gameWorkspace.module.css'

type RegisteredComponent = GameComponent & { type: GameComponentType }

/** Expose the selected role's registered fields. Drawing, save and Play read
 * the same effective values. A scene edit can keep, revert or publish a local
 * field difference without changing the shape of the authoring record. */
export function GameComponentFields({
  component, owned, shared, sparse, player, disabled, compositions, removeIssue,
  onOpenComposition, onChange, onApply, onRemove,
}: {
  component: RegisteredComponent
  owned: boolean
  shared?: GameComponent
  sparse?: SceneEntity['componentFieldOverrides']
  player: boolean
  disabled: boolean
  compositions: readonly GameCompositionOption[]
  removeIssue?: string
  onOpenComposition(id: string): void
  onChange(label: string, edit: GameComponentEdit): void
  onApply?(patch: GameComponentFieldOverride, instanceValue: string, sourceValue: string): void
  onRemove(): void
}) {
  const meta = GAME_COMPONENT_TYPES[component.type]
  const removeExplanation = useId()
  /** Resolve the authoring label for fields backed by stable IDs. */
  const display = (field: GameComponentField, value: number | string) => {
    if (field === 'visual2d.compositionId') return compositions.find(item => item.id === value)?.name ?? String(value)
    if (field === 'shape2d.kind' && isGameShape2DKind(value)) return GAME_SHAPE_2D_KIND_LABELS[value]
    return String(value)
  }

  /** Local components retain their IDs on field changes. Sparse differences
   * go away when the value returns to the current source default. */
  const changeField = (field: GameComponentField, value: unknown, sharedValue: unknown) => {
    const patch = makeGameComponentFieldOverride(field, value)
    if (!patch) return
    const edit: GameComponentEdit = !owned && value === sharedValue ? { kind: 'reset', field } : { kind: 'field', patch }
    onChange(`Set ${GAME_COMPONENT_FIELDS[field].label}`, edit)
  }

  return <fieldset className={workspaceStyles.fields}>
    <legend>{meta.label}</legend>
    {GAME_COMPONENT_FIELD_IDS.map(key => {
      const field = GAME_COMPONENT_FIELDS[key]
      if (component.type !== field.role) return null
      if (component.type === 'visual2d' && (component.sprite || component.model)) return null
      if (field.kind === 'animationReference') return null
      const value = gameComponentFieldValue(component, key)
      const sharedValue = shared && gameComponentFieldValue(shared, key)
      const sameType = typeof sharedValue === 'string' || typeof sharedValue === 'number'
      const isOverride = !!shared && (owned || !!sparse?.some(patch => patch.field === key))
      const patch = makeGameComponentFieldOverride(key, value)
      let resetDefault: number | undefined
      if (typeof sharedValue === 'number') resetDefault = sharedValue
      else if (field.kind === 'number') {
        if (field.role === 'shape2d' && component.type === 'shape2d') resetDefault = gameShape2DDefaults(component.kind)[field.property]
        else resetDefault = field.role === 'boxCollider2d' && player ? GAME_PLAYER_BOX_SIZE : field.defaultValue
      }
      return <div key={key} className={styles.field}>
        {key === 'visual2d.compositionId' && typeof value === 'string' &&
          <label className={workspaceStyles.field}>
            <span>Composition</span>
            <select className={workspaceStyles.input} disabled={disabled || (component.type === 'visual2d' && !!component.sourceLayerId)} value={value}
              onChange={event => changeField(key, event.currentTarget.value, sharedValue)}>
              {!compositions.some(item => item.id === value) && <option value={value}>Missing composition · {value}</option>}
              {compositions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
        {field.kind === 'number' && typeof value === 'number' &&
          <NumberField label={field.label} unit={field.unit} disabled={disabled} value={value} resetValue={resetDefault} sourceRevision={component}
            min={field.min} max={field.max} step={field.step} integer={'integer' in field} onChange={next => changeField(key, next, sharedValue)} />}
        {(field.kind === 'shapeKind' || field.kind === 'color') && typeof value === 'string' &&
          <GameShapeFieldInput kind={field.kind} label={field.label} value={value} disabled={disabled}
            onChange={next => changeField(key, next, sharedValue)} />}
        {sameType && <p className={styles.fieldScope}>
          <span className={styles.badge} data-scope={isOverride ? 'override' : 'inherited'}>{isOverride ? 'Overridden' : 'Inherited'}</span>
          <span>Definition · {display(key, sharedValue)}</span>
        </p>}
        {isOverride && sameType && <div className={workspaceStyles.groupActions}>
          <button type="button" className="desktop-project-button" disabled={disabled}
            onClick={() => onChange(`Revert ${field.label}`, { kind: 'reset', field: key })}>Revert {field.label}</button>
          {patch && onApply && value !== sharedValue && <button type="button" className="desktop-project-button" disabled={disabled}
            onClick={() => onApply(patch, display(key, patch.value), display(key, sharedValue))}>Apply {field.label} to source</button>}
        </div>}
      </div>
    })}
    {component.type === 'visual2d' && component.sprite && <p className={styles.help}>
      Sprite · {component.sprite.width} × {component.sprite.height} design units
    </p>}
    {component.type === 'visual2d' && component.model && <p className={styles.help}>Linked 3D Modeling source</p>}
    {component.type === 'visual2d' && !component.sprite && !component.model &&
      <button type="button" className="desktop-project-button"
        disabled={disabled || !compositions.some(item => item.id === component.compositionId)}
        onClick={() => onOpenComposition(component.compositionId)}>Open composition</button>}
    {component.type === 'animationController2d' &&
      <p className={styles.help}>Use the Scene instance’s Animation Controller section to bind a State Machine and its Speed parameter.</p>}
    {owned && <>
      <button type="button" className="desktop-project-button" disabled={disabled} aria-disabled={!!removeIssue || disabled}
        aria-describedby={removeIssue ? removeExplanation : undefined}
        onClick={() => { if (!removeIssue && !disabled) onRemove() }}>
        {shared ? `Reset ${meta.label} to definition` : `Remove ${meta.label}`}
      </button>
      {removeIssue && <small className={styles.help} id={removeExplanation}>Removal unavailable · {removeIssue}</small>}
    </>}
  </fieldset>
}
