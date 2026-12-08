'use client'

import { type GameDataField } from '@/lib/game/data/gameData'
import { NumberField } from './GameInspectorInputs'
import styles from './gameSetup.module.css'

/** Edit the current Game's private settings draft. IDs survive label and default edits. */
export function GameDataSettings({ fields, disabled, onChange }: {
  fields: readonly GameDataField[]
  disabled: boolean
  onChange(fields: readonly GameDataField[]): void
}) {
  const replace = (field: GameDataField) => onChange(fields.map(item => item.id === field.id ? field : item))
  const add = () => {
    const names = new Set(fields.map(field => field.name.trim().toLowerCase()))
    let number = fields.length + 1
    while (names.has(`value ${number}`)) number++
    onChange([...fields, { id: crypto.randomUUID(), name: `Value ${number}`, type: 'number', defaultValue: 0 }])
  }
  return <>
    <p>Set the initial values for this Game. Visual Code can change them during Play.</p>
    {fields.map((field, index) => <fieldset key={field.id} className={styles.control} disabled={disabled}>
      <legend>{field.name.trim() || `Value ${index + 1}`}</legend>
      <label className={styles.control}>Name
        <input aria-label={`Game Data name ${index + 1}`} value={field.name} maxLength={120}
          onChange={event => replace({ ...field, name: event.currentTarget.value })} />
      </label>
      <label className={styles.control}>Type
        <select aria-label={`Game Data type ${index + 1}`} value={field.type}
          onChange={event => {
            const next = event.currentTarget.value
            if (next !== field.type) replace(next === 'boolean' ? { ...field, type: 'boolean', defaultValue: false }
              : next === 'string' ? { ...field, type: 'string', defaultValue: '' } : { ...field, type: 'number', defaultValue: 0 })
          }}>
          <option value="number">Number</option>
          <option value="boolean">Boolean</option>
          <option value="string">Text</option>
        </select>
      </label>
      {field.type === 'number' ? <NumberField label={`Default value ${index + 1}`} value={field.defaultValue}
        disabled={disabled} sourceRevision={field} resetValue={0}
        onChange={defaultValue => replace({ ...field, defaultValue })} />
        : field.type === 'boolean' ? <label><input type="checkbox" aria-label={`Default value ${index + 1}`} checked={field.defaultValue}
          onChange={event => replace({ ...field, defaultValue: event.currentTarget.checked })} /> On by default</label>
          : <label className={styles.control}>Default text
            <input aria-label={`Default value ${index + 1}`} maxLength={2048} value={field.defaultValue}
              onChange={event => replace({ ...field, defaultValue: event.currentTarget.value })} />
          </label>}
      <button type="button" className="desktop-project-button" aria-label={`Remove ${field.name || index + 1}`}
        onClick={() => onChange(fields.filter(item => item.id !== field.id))}>Remove</button>
    </fieldset>)}
    <button type="button" className="desktop-project-button" disabled={disabled || fields.length >= 64} onClick={add}>Add Game Data</button>
  </>
}
