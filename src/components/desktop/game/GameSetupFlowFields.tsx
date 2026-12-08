'use client'

import { useState } from 'react'
import { GAME_SETUP_FIELDS } from '@/lib/game/parameters/construction'
import type { GameParameter, GameSetupBinding, GameSetupField } from '@/lib/game/parameters/types'
import type { GameAssemblyMember } from '@/lib/game/types'
import styles from './gameWorkspace.module.css'

/** Connect approved numeric inputs to Assembly member geometry. The Workshop
 * owns the private draft, Preview and the atomic Apply command. */
export function GameSetupFlowFields({ fields, members, bindings, disabled, onChange }: {
  fields: readonly GameParameter[]; members: readonly GameAssemblyMember[]; bindings: readonly GameSetupBinding[]
  disabled: boolean; onChange(bindings: readonly GameSetupBinding[]): void
}) {
  const numbers = fields.filter(field => field.type === 'number' && field.unit === 'design units')
  const [parameterId, setParameter] = useState('')
  const [memberId, setMember] = useState('')
  const [field, setField] = useState<GameSetupField>('shape2d.width')
  const valid = numbers.some(item => item.id === parameterId) && members.some(item => item.id === memberId)
    && !bindings.some(item => item.memberId === memberId && item.field === field)
  return <fieldset className={styles.fields}>
    <legend>Setup Flow</legend>
    {(!numbers.length || !members.length) && <p>Add a member and a Number parameter with unit “design units”.</p>}
    {!!numbers.length && !!members.length && <>
      <label className={styles.field}><span>Input parameter</span>
        <select className={styles.input} disabled={disabled} value={parameterId} onChange={event => setParameter(event.currentTarget.value)}>
          <option value="">Choose parameter</option>
          {numbers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className={styles.field}><span>Target member</span>
        <select className={styles.input} disabled={disabled} value={memberId} onChange={event => setMember(event.currentTarget.value)}>
          <option value="">Choose member</option>
          {members.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className={styles.field}><span>Target field</span>
        <select className={styles.input} disabled={disabled} value={field}
          onChange={event => setField(event.currentTarget.value as GameSetupField)}>
          {Object.entries(GAME_SETUP_FIELDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <button type="button" className="desktop-project-button" disabled={disabled || !valid || bindings.length >= 128}
        onClick={() => onChange([...bindings, { id: crypto.randomUUID(), parameterId, memberId, field }])}>Add Setup Binding</button>
    </>}
    {bindings.map(binding => <div key={binding.id}>
      <span>{fields.find(item => item.id === binding.parameterId)?.name ?? 'Missing parameter'}
        {' → '}{members.find(item => item.id === binding.memberId)?.name ?? 'Missing member'}
        {' · '}{GAME_SETUP_FIELDS[binding.field]}</span>
      <button type="button" className="desktop-project-button" disabled={disabled}
        onClick={() => onChange(bindings.filter(item => item.id !== binding.id))}>Remove Binding</button>
    </div>)}
  </fieldset>
}
