'use client'

import { useMemo, useState } from 'react'
import ScrubInput from '@/components/inputs/ScrubInput'
import { makeGameComponentFieldOverride } from '@/lib/game/componentRegistry'
import { resolveLevelEntities } from '@/lib/game/project'
import { applyGameVariant } from '@/lib/game/presentation/applyGameVariant'
import { GAME_VARIANT_FIELDS, gameVariantFieldsFor, gameVariantValue } from '@/lib/game/presentation/variantFields'
import type { GameVariant, GameVariantField } from '@/lib/game/presentation/types'
import type { GameProjectSourceV1, Level } from '@/lib/game/types'
import { editGameLevel, type GameCompositionOption, type GameSourceEdit } from './gameAuthoring'
import { GameShapeFieldInput } from './GameShapeFieldInput'
import styles from './gameWorkspace.module.css'

/** Author saved level variants and apply the whole selected option through
 * the existing editor command. In-progress field entry stays outside history. */
export function GameVariantFields({ source, level, compositions, disabled, onEdit }: {
  source: GameProjectSourceV1
  level: Level
  compositions: readonly GameCompositionOption[]
  disabled: boolean
  onEdit: GameSourceEdit
}) {
  const [selection, setSelection] = useState<string>()
  const [target, setTarget] = useState<string>()
  const [property, setProperty] = useState<GameVariantField>()
  const [draft, setDraft] = useState<string | number>()
  const variants = level.variants ?? []
  const variant = variants.find(item => item.id === selection) ?? variants[0]
  const entities = useMemo(() => {
    try { return resolveLevelEntities(source, level).entities }
    catch { return [] }
  }, [source, level])
  const entity = entities.find(item => item.id === target) ?? entities.find(item => gameVariantFieldsFor(item).length > 0)
  const choices = gameVariantFieldsFor(entity)
  const field = property && choices.includes(property) ? property : choices[0]
  const definition = field && GAME_VARIANT_FIELDS[field]
  const owner = entity?.components.find(item => item.type === (definition && definition.role))
  const current = owner && field ? gameVariantValue(owner, field) : undefined
  const value = draft ?? current

  /** Change one variant record while preserving each unrelated level and entity. */
  const update = (label: string, edit: (value: GameVariant) => GameVariant) => {
    if (variant) onEdit(label, project => editGameLevel(project, level.id, active => ({
      ...active, variants: active.variants?.map(item => item.id === variant.id ? edit(item) : item),
    })))
  }
  const add = () => {
    const id = crypto.randomUUID()
    onEdit('Create level variant', project => editGameLevel(project, level.id, active => ({
      ...active, variants: [...(active.variants ?? []), { id, name: `Variant ${(active.variants?.length ?? 0) + 1}`, patches: [] }],
    })))
    setSelection(id)
  }
  const addPatch = () => {
    if (!entity || !field) return
    const override = makeGameComponentFieldOverride(field, value)
    if (!override || (override.field === 'visual2d.compositionId' && !compositions.some(item => item.id === override.value))) return
    const patch = { entityId: entity.id, ...override }
    update('Set variant property', previous => ({
      ...previous, patches: [...previous.patches.filter(item => item.entityId !== patch.entityId || item.field !== patch.field), patch],
    }))
    setDraft(undefined)
  }
  const apply = () => {
    if (variant) onEdit('Apply level variant', project => {
      if (!project) throw new Error('The Game project is missing.')
      return applyGameVariant(project, level.id, variant.id, new Set(compositions.map(item => item.id)))
    })
  }

  return <details className={styles.fields}>
    <summary>Level variants</summary>
    {!!variants.length && <label className={styles.field}><span>Variant</span>
      <select value={variant?.id} className={styles.input} disabled={disabled} onChange={event => {
        setSelection(event.currentTarget.value); setDraft(undefined)
      }}>
        {variants.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>}
    <div className={styles.groupActions}>
      <button type="button" className="desktop-project-button" disabled={disabled || variants.length >= 64} onClick={add}>Add variant</button>
      {variant && <button type="button" className="desktop-project-button desktop-primary"
        disabled={disabled || !variant.patches.length} onClick={apply}>Apply variant</button>}
    </div>
    {variant && <>
      <label className={styles.field}><span>Variant name</span>
        <input key={`${variant.id}/${variant.name}`} className={styles.input} defaultValue={variant.name} disabled={disabled} maxLength={120}
          onBlur={event => {
            const name = event.currentTarget.value.trim()
            if (name && name !== variant.name) update('Rename level variant', previous => ({ ...previous, name }))
            else event.currentTarget.value = variant.name
          }} onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }} />
      </label>
      {variant.patches.length > 0 && <ul aria-label="Variant properties">
        {variant.patches.map(patch => <li key={`${patch.entityId}/${patch.field}`}>
          <span>{entities.find(item => item.id === patch.entityId)?.name ?? 'Missing object'} · {GAME_VARIANT_FIELDS[patch.field].label} · {
            patch.field === 'visual2d.compositionId' ? compositions.find(item => item.id === patch.value)?.name ?? 'Missing composition' : patch.value
          }</span>{' '}
          <button type="button" className="desktop-project-button" disabled={disabled}
            aria-label={`Remove ${GAME_VARIANT_FIELDS[patch.field].label} from variant`}
            onClick={() => update('Remove variant property', previous => ({ ...previous,
              patches: previous.patches.filter(item => item.entityId !== patch.entityId || item.field !== patch.field),
            }))}>Remove</button>
        </li>)}
      </ul>}
      {entity && definition && <fieldset className={styles.fields}>
        <legend>Property change</legend>
        <label className={styles.field}><span>Target object</span>
          <select className={styles.input} value={entity.id} disabled={disabled} onChange={event => {
            setTarget(event.currentTarget.value); setProperty(undefined); setDraft(undefined)
          }}>
            {entities.filter(item => gameVariantFieldsFor(item).length > 0).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={styles.field}><span>Target property</span>
          <select className={styles.input} value={field} disabled={disabled} onChange={event => {
            const key = choices.find(item => item === event.currentTarget.value)
            setProperty(key); setDraft(undefined)
          }}>
            {choices.map(item => <option key={item} value={item}>{GAME_VARIANT_FIELDS[item].label}</option>)}
          </select>
        </label>
        {definition.kind === 'composition' && <label className={styles.field}><span>Composition value</span>
          <select className={styles.input} value={typeof value === 'string' ? value : ''} disabled={disabled}
            onChange={event => setDraft(event.currentTarget.value)}>
            {typeof value === 'string' && !compositions.some(item => item.id === value) && <option value={value}>Missing composition</option>}
            {compositions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        {definition.kind === 'number' && <div className={styles.field}>
          <span>Property value</span>
          <ScrubInput fieldLabel="Variant property value" className={styles.numeric} disabled={disabled}
            value={typeof value === 'number' ? value : definition.min} min={definition.min} max={definition.max}
            resetValue={typeof current === 'number' ? current : undefined} onChange={setDraft} />
        </div>}
        {(definition.kind === 'shapeKind' || definition.kind === 'color') && typeof value === 'string' &&
          <GameShapeFieldInput kind={definition.kind} label={definition.label} value={value}
            disabled={disabled} onChange={setDraft} />}
        <button type="button" className="desktop-project-button" disabled={disabled || variant.patches.length >= 256}
          onClick={addPatch}>Set variant value</button>
      </fieldset>}
    </>}
  </details>
}
