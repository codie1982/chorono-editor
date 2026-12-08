'use client'

import type { GameDataField } from '@/lib/game/data/gameData'
import { gameUiScreenParameterCandidates, type GameUiScreenCompositionSource } from '@/lib/game/ui-screen/binding'
import type { GameHudCompositionLink, GameUiScreenDataBinding } from '@/lib/game/ui-screen/types'
import styles from './gameSetup.module.css'

/** Edit multiple typed destinations on the active 2D instance. Existing health
 * bindings reserve their own target, and unresolved rows stay repairable. */
export function GameHudDataFields({ fields, source, link, disabled, onChange }: {
  fields: readonly GameDataField[]
  source?: GameUiScreenCompositionSource
  link: GameHudCompositionLink
  disabled: boolean
  onChange(bindings: readonly GameUiScreenDataBinding[]): void
}) {
  const bindings = link.dataBindings ?? []
  const targets = [...gameUiScreenParameterCandidates(source), ...gameUiScreenParameterCandidates(source, 'boolean'),
    ...gameUiScreenParameterCandidates(source, 'string')]
  const choices = (row?: GameUiScreenDataBinding) => targets.filter(target =>
    target.id !== link.parameterBinding?.parameterId && !bindings.some(binding => binding !== row && binding.parameterId === target.id))
  const replace = (row: GameUiScreenDataBinding, next: GameUiScreenDataBinding) =>
    onChange(bindings.map(binding => binding === row ? next : binding))
  const isPublished = (id: string, type: string) => source?.gameInterface?.values.some(port => port.id === id && port.type === type)
  const available = choices().find(target => (!source?.gameInterface || isPublished(target.id, target.type))
    && fields.some(field => field.type === target.type))
  return <fieldset className={styles.control} disabled={disabled}>
    <legend>Game Data Bindings</legend>
    {bindings.map(row => {
      const options = choices(row).filter(item => !source?.gameInterface || isPublished(item.id, item.type)
        || item.id === row.parameterId && !row.publishedType)
      const target = options.find(item => item.id === row.parameterId)
      const compatible = fields.filter(field => field.type === target?.type)
      return <div key={row.parameterId} className={styles.control}>
        <label className={styles.control}>2D target parameter
          <select value={row.parameterId} aria-invalid={!target || undefined} onChange={event => {
            const next = options.find(item => item.id === event.currentTarget.value)
            const field = next && (fields.find(item => item.id === row.fieldId && item.type === next.type)
              ?? fields.find(item => item.type === next.type))
            if (next && field) replace(row, { parameterId: next.id, fieldId: field.id,
              ...(isPublished(next.id, next.type) && { publishedType: field.type }) })
          }}>
            {!target && <option value={row.parameterId}>Unavailable · {row.parameterId}</option>}
            {options.filter(item => item === target || fields.some(field => field.type === item.type)).map(item =>
              <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className={styles.control}>Game Data field
          <select value={row.fieldId} aria-invalid={!compatible.some(field => field.id === row.fieldId) || undefined}
            onChange={event => replace(row, { ...row, fieldId: event.currentTarget.value })}>
            {!compatible.some(field => field.id === row.fieldId) && <option value={row.fieldId}>Unavailable · {row.fieldId}</option>}
            {compatible.map(field => <option key={field.id} value={field.id}>{field.name}</option>)}
          </select>
        </label>
        <button type="button" className="desktop-project-button" aria-label={`Remove binding for ${target?.name ?? row.parameterId}`}
          onClick={() => onChange(bindings.filter(binding => binding !== row))}>Remove binding</button>
      </div>
    })}
    <button type="button" className="desktop-project-button" disabled={disabled || !available || bindings.length >= 64}
      onClick={() => {
        const field = fields.find(item => item.type === available?.type)
        if (available && field) onChange([...bindings, { parameterId: available.id, fieldId: field.id,
          ...(isPublished(available.id, available.type) && { publishedType: field.type }) }])
      }}>Add Data Binding</button>
    {!fields.length && <small>Define values in Game Settings → Game Data.</small>}
  </fieldset>
}
