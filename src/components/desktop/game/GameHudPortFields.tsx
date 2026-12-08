'use client'

import type { GameDataField } from '@/lib/game/data/gameData'
import type { GameHudCompositionLink, GameUiScreenCompositionSource } from '@/lib/game/ui-screen'
import { describeGameHudPortIssue } from '@/lib/game/ui-screen/motionHudBindings'
import styles from './gameSetup.module.css'

/** Edit the same composition interface routes in Game Settings and UI Screen.
 * Unpublished ports remain visible as removable, identified source errors. */
export function GameHudPortFields({ link, source, fields, disabled, onChange }: {
  link: GameHudCompositionLink
  source?: GameUiScreenCompositionSource
  fields: readonly GameDataField[]
  disabled: boolean
  onChange(link: GameHudCompositionLink): void
}) {
  const events = link.eventBindings ?? []
  const commands = link.commandBindings ?? []
  const schema = source?.gameInterface
  if (!schema && !events.length && !commands.length) return null
  const issue = source && describeGameHudPortIssue(link, source, fields)
  return <fieldset className={styles.control} disabled={disabled}>
    <legend>Motion Game Interface</legend>
    {schema?.events.map(port => {
      const row = events.find(binding => binding.portId === port.id)
      const selected = row?.source === 'gameData' ? `data:${row.fieldId}` : row?.source ?? ''
      return <label key={port.id} className={styles.control}>
        <span>Event input · {port.name}</span>
        <select aria-label={`Event input · ${port.name}`} value={selected} onChange={event => {
          const next = event.currentTarget.value
          const remaining = events.filter(binding => binding.portId !== port.id)
          const field = fields.find(item => `data:${item.id}` === next)
          onChange({ ...link, eventBindings: field ? [...remaining, { portId: port.id, source: 'gameData', fieldId: field.id }]
            : next === 'visualCode' ? [...remaining, { portId: port.id, source: 'visualCode' }] : remaining })
        }}>
          <option value="">Unbound</option>
          <option value="visualCode">Visual Code · Send HUD Event</option>
          {row?.source === 'gameData' && !fields.some(field => field.id === row.fieldId)
            && <option value={selected}>Missing field · {row.fieldId}</option>}
          {fields.map(field => <option value={`data:${field.id}`} key={field.id}>{field.name} changes</option>)}
        </select>
      </label>
    })}
    {schema?.commands.map(port => <label key={port.id} className={styles.control}>
      <span>Command output · {port.name}</span>
      <select aria-label={`Command output · ${port.name}`} value={commands.find(binding => binding.portId === port.id)?.action ?? ''}
        onChange={event => {
          const action = event.currentTarget.value
          const remaining = commands.filter(binding => binding.portId !== port.id)
          onChange({ ...link, commandBindings: action === 'pause' || action === 'hudCommand'
            ? [...remaining, { portId: port.id, action }] : remaining })
        }}>
        <option value="">Unbound</option>
        <option value="pause">Game Flow · Pause Game</option>
        <option value="hudCommand">Visual Code · On HUD Command</option>
      </select>
    </label>)}
    {events.filter(row => !schema?.events.some(port => port.id === row.portId)).map(row => <button key={row.portId}
      type="button" className="desktop-project-button"
      onClick={() => onChange({ ...link, eventBindings: events.filter(item => item !== row) })}>Remove missing event {row.portId}</button>)}
    {commands.filter(row => !schema?.commands.some(port => port.id === row.portId)).map(row => <button key={row.portId}
      type="button" className="desktop-project-button"
      onClick={() => onChange({ ...link, commandBindings: commands.filter(item => item !== row) })}>Remove missing command {row.portId}</button>)}
    {issue && <small className={styles.fieldError} role="status">{issue}</small>}
  </fieldset>
}
