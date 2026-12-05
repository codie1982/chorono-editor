'use client'

import { useState } from 'react'
import type { GameParameter, GameParameterValue } from '@/lib/game/parameters/types'
import type { SceneEntity } from '@/lib/game/types'
import { NameField, NumberField } from './GameInspectorInputs'
import styles from './gameWorkspace.module.css'

/** Give a newly chosen type an editable default while retaining field identity. */
function parameterOfType(field: Pick<GameParameter, 'id' | 'name' | 'exposed' | 'writable'>,
  type: GameParameter['type']): GameParameter {
  const { id, name, exposed, writable } = field
  const identity = { id, name, exposed, writable }
  switch (type) {
    case 'number': return { ...identity, type, unit: '', defaultValue: 0 }
    case 'boolean': return { ...identity, type, defaultValue: false }
    case 'option': return { ...identity, type, defaultValue: 'option-1', options: [{ id: 'option-1', name: 'Option 1' }] }
    case 'actor': return { ...identity, type, defaultValue: null }
  }
}

const typeLabels = { number: 'Number', boolean: 'Boolean', option: 'Option', actor: 'Actor reference' } as const

/** Shared editors for a definition's default or a concrete Actor's local literal. */
export function GameParameterValueField({ field, label, value, actors = [], disabled, onChange }: {
  field: GameParameter; label: string; value: GameParameterValue; actors?: readonly SceneEntity[]
  disabled: boolean; onChange(value: GameParameterValue): boolean | void
}) {
  if (field.type === 'number') return <NumberField label={label} unit={field.unit} value={typeof value === 'number' ? value : field.defaultValue}
    min={field.min} max={field.max} step={0.1} resetValue={field.defaultValue} disabled={disabled} onChange={onChange} />
  return <label className={styles.field}>
    <span>{label}</span>
    <select className={styles.input} value={value === null ? '' : String(value)} disabled={disabled} onChange={event => {
      const next = event.currentTarget.value
      onChange(field.type === 'boolean' ? next === 'true' : next || null)
    }}>
      {field.type === 'boolean' ? <><option value="false">False</option><option value="true">True</option></>
        : field.type === 'option' ? field.options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)
          : <><option value="">None</option>{typeof value === 'string' && !actors.some(actor => actor.id === value)
            && <option value={value}>Missing Actor · {value}</option>}
          {actors.map(actor => <option key={actor.id} value={actor.id}>{actor.name}</option>)}</>}
    </select>
  </label>
}

/** Edit the selected field in the private Workshop draft. Only Apply publishes it. */
export function GameParameterSchemaFields({ fields, disabled, onChange }: {
  fields: readonly GameParameter[]; disabled: boolean; onChange(fields: readonly GameParameter[]): void
}) {
  const [selection, select] = useState<string>()
  const field = fields.find(item => item.id === selection) ?? fields[0]
  const changeField = (next: GameParameter) => onChange(fields.map(item => item.id === next.id ? next : item))
  return <section aria-label="Custom parameter schema">
    <h3>Custom parameters</h3>
    <button type="button" className="desktop-project-button" disabled={disabled || fields.length >= 64} onClick={() => {
      let index = fields.length + 1
      while (fields.some(item => item.name === `Parameter ${index}`)) index++
      const id = crypto.randomUUID()
      onChange([...fields, parameterOfType({ id, name: `Parameter ${index}`, exposed: true }, 'number')])
      select(id)
    }}>Add Parameter</button>
    {field && <>
      <label className={styles.field}><span>Parameter</span>
        <select className={styles.input} value={field.id} onChange={event => select(event.currentTarget.value)}>
          {fields.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <div key={field.id}>
        <NameField label="Parameter name" value={field.name} disabled={disabled} onChange={name => changeField({ ...field, name })} />
        <label className={styles.field}><span>Type</span>
          <select className={styles.input} value={field.type} disabled={disabled}
            onChange={event => changeField(parameterOfType(field, event.currentTarget.value as GameParameter['type']))}>
            {Object.entries(typeLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
          </select>
        </label>
        {field.type === 'number' && <>
          <label className={styles.field}><span>Unit</span>
            <select className={styles.input} value={field.unit} disabled={disabled}
              onChange={event => changeField({ ...field, unit: event.currentTarget.value })}>
              {!['', 'design units', 'design units/s', 'ticks', 's', '°'].includes(field.unit) && <option value={field.unit}>{field.unit}</option>}
              <option value="">Unitless</option><option value="design units">Design units</option>
              <option value="design units/s">Design units/s</option><option value="ticks">Ticks</option>
              <option value="s">Seconds</option><option value="°">Degrees</option>
            </select>
          </label>
          {(['min', 'max'] as const).map(bound => <div key={bound}>
            <label><input type="checkbox" checked={field[bound] !== undefined} disabled={disabled}
              onChange={event => changeField({ ...field, [bound]: event.currentTarget.checked ? field.defaultValue : undefined })} />
            {bound === 'min' ? 'Use minimum' : 'Use maximum'}</label>
            {field[bound] !== undefined && <NumberField label={bound === 'min' ? 'Minimum' : 'Maximum'} value={field[bound]}
              unit={field.unit} disabled={disabled} step={0.1} onChange={value => changeField({ ...field, [bound]: value })} />}
          </div>)}
        </>}
        {field.type === 'option' && <>
          {field.options.map((option, index) => <NameField key={option.id} label={`Option ${index + 1}`} value={option.name} disabled={disabled}
            onChange={name => changeField({ ...field, options: field.options.map(item => item.id === option.id ? { ...item, name } : item) })} />)}
          <button type="button" className="desktop-project-button" disabled={disabled || field.options.length >= 32}
            onClick={() => changeField({ ...field, options: [...field.options, { id: crypto.randomUUID(), name: `Option ${field.options.length + 1}` }] })}>
            Add Option
          </button>
        </>}
        {field.type !== 'actor' && <GameParameterValueField field={field} label="Default value" value={field.defaultValue} disabled={disabled}
          onChange={value => {
            if (field.type === 'number' && typeof value === 'number') changeField({ ...field, defaultValue: value })
            if (field.type === 'boolean' && typeof value === 'boolean') changeField({ ...field, defaultValue: value })
            if (field.type === 'option' && typeof value === 'string') changeField({ ...field, defaultValue: value })
          }} />}
        <label><input type="checkbox" checked={field.exposed} disabled={disabled}
          onChange={event => changeField({ ...field, exposed: event.currentTarget.checked })} />Expose to Actor</label>
        <label><input type="checkbox" checked={!!field.writable} disabled={disabled}
          onChange={event => changeField({ ...field, writable: event.currentTarget.checked })} />Writable during Play</label>
        <button type="button" className="desktop-project-button" disabled={disabled}
          onClick={() => onChange(fields.filter(item => item.id !== field.id))}>Remove Parameter</button>
      </div>
    </>}
  </section>
}
