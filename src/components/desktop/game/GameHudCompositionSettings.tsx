'use client'

import type { GameDataField } from '@/lib/game/data/gameData'
import { GameHudDataFields } from './GameHudDataFields'
import { GameHudPortFields } from './GameHudPortFields'
import { useId } from 'react'
import type { SceneParameter } from '@/lib/types'
import type { GameHudCompositionLink, GameHudCompositionSource } from '@/lib/game/ui-screen'
import styles from './gameSetup.module.css'

/** Bind an optional gameplay value to the linked 2D composition. Its layers,
 * layout and animation are edited in the source workspace. */
export function GameHudCompositionSettings({ link, source, parameters, fields, parameterUnavailable, issue, showIssue, dirty, saving, onOpen, onChange }: {
  link: GameHudCompositionLink
  source?: GameHudCompositionSource
  parameters: readonly SceneParameter[]
  fields: readonly GameDataField[]
  parameterUnavailable: boolean
  issue?: string
  showIssue: boolean
  dirty: boolean
  saving: boolean
  onOpen?(id: string): void
  onChange(link: GameHudCompositionLink): void
}) {
  const issueId = useId()
  const parameterId = link.parameterBinding?.parameterId
  const unavailableName = source?.parameters?.find(parameter => parameter.id === parameterId)?.name ?? parameterId
  return <>
    <label className={styles.control}>
      <span>HUD health parameter</span>
      <select value={parameterId ?? ''} disabled={saving || !source} aria-invalid={parameterUnavailable || undefined}
        aria-describedby={showIssue && parameterUnavailable && issue ? issueId : undefined} onChange={event => {
          const nextId = event.currentTarget.value
          if (nextId && !parameters.some(parameter => parameter.id === nextId)) return
          onChange({ ...link, parameterBinding: nextId ? { source: 'player.health.ratio', parameterId: nextId } : undefined })
        }}>
        <option value="">Source default</option>
        {parameterId && (!source || parameterUnavailable) && <option value={parameterId} disabled>
          Unavailable · {unavailableName}
        </option>}
        {parameters.map(parameter => <option key={parameter.id} value={parameter.id}>{parameter.name}</option>)}
      </select>
      {showIssue && parameterUnavailable && issue && <small className={styles.fieldError} id={issueId} role="status">{issue}</small>}
    </label>
    <small>The composition supplies the HUD layout and animation. Player health drives the selected numeric parameter from 0 to 1.</small>
    <GameHudDataFields fields={fields} source={source} link={link} disabled={saving || !source}
      onChange={dataBindings => onChange({ ...link, dataBindings })} />
    <GameHudPortFields fields={fields} source={source} link={link} disabled={saving} onChange={onChange} />
    {source && onOpen && <button type="button" className="desktop-project-button" disabled={saving || dirty}
      onClick={() => onOpen(link.compositionId)}>Open 2D Source</button>}
    {source && dirty && <small>Apply or revert settings before opening the source.</small>}
  </>
}
