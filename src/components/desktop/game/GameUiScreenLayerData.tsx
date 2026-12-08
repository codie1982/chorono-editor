'use client'

import type { GameDataField } from '@/lib/game/data/gameData'
import { GameHudDataFields } from './GameHudDataFields'
import { GameHudPortFields } from './GameHudPortFields'
import { gameUiScreenParameterCandidates, type GameUiScreenElement } from '@/lib/game/ui-screen'
import type { ChronoScene } from '@/lib/types'
import type { GameCompositionOption } from './gameAuthoring'
import fields from './gameSetup.module.css'
import styles from './gameUiScreen.module.css'

type LayerEdit = (label: string, update: (element: GameUiScreenElement) => GameUiScreenElement) => boolean

/** Offer only the Game data that the selected layer's destination can consume.
 * A stale linked asset or parameter stays visible so it can be repaired in place. */
export function GameUiScreenLayerData({ element, disabled, compositions, compositionSources, dataFields, onOpenComposition, onEdit }: {
  element: GameUiScreenElement
  disabled: boolean
  compositions: readonly GameCompositionOption[]
  compositionSources?: ReadonlyMap<string, ChronoScene>
  dataFields?: readonly GameDataField[]
  onOpenComposition?(id: string): void
  onEdit: LayerEdit
}) {
  if (element.kind === 'text') return <fieldset className={styles.properties} disabled={disabled}>
    <legend>Data Binding</legend>
    <label className={fields.control}>
      <span>Text content source</span>
      <select value={element.textBinding ?? ''} onChange={event => {
        const textBinding = event.currentTarget.value === 'player.health' ? 'player.health' : undefined
        onEdit('Bind UI Screen Text', current => current.kind === 'text' && current.textBinding !== textBinding
          ? { ...current, textBinding } : current)
      }}>
        <option value="">Authored text</option>
        <option value="player.health">Player health · points</option>
      </select>
    </label>
  </fieldset>

  if (element.kind === 'shape') return <fieldset className={styles.properties} disabled={disabled}>
    <legend>Data Binding</legend>
    <label className={fields.control}>
      <span>Shape fill source</span>
      <select value={element.fillBinding ?? ''} onChange={event => {
        const fillBinding = event.currentTarget.value === 'player.health.ratio' ? 'player.health.ratio' : undefined
        onEdit('Bind UI Screen Fill', current => current.kind === 'shape' && current.fillBinding !== fillBinding
          ? { ...current, fillBinding } : current)
      }}>
        <option value="">Full shape</option>
        <option value="player.health.ratio">Player health ratio · 0–1</option>
      </select>
    </label>
  </fieldset>

  if (element.kind !== 'composition') return null
  const source = compositionSources?.get(element.compositionId)
  const sources = compositions.filter(item => compositionSources?.has(item.id))
  const linked = sources.some(item => item.id === element.compositionId)
  const parameters = gameUiScreenParameterCandidates(source).filter(item => !element.dataBindings?.some(binding => binding.parameterId === item.id))
  const parameterId = element.parameterBinding?.parameterId
  const invalidParameter = parameterId !== undefined && !parameters.some(parameter => parameter.id === parameterId)
  const repairTarget = source?.parameters.find(parameter => parameter.id === parameterId)
  return <>
    <fieldset className={styles.properties} disabled={disabled}>
      <legend>Linked 2D Source</legend>
      <label className={fields.control}>
        <span>2D composition</span>
        <select value={element.compositionId} aria-invalid={!linked || undefined} onChange={event => {
          const compositionId = event.currentTarget.value
          if (!sources.some(item => item.id === compositionId)) return
          onEdit('Relink UI Screen Composition', current => current.kind === 'composition' && current.compositionId !== compositionId
            ? { ...current, compositionId, parameterBinding: undefined, dataBindings: undefined,
              eventBindings: undefined, commandBindings: undefined } : current)
        }}>
          {!linked && <option value={element.compositionId} disabled>Missing composition · {element.compositionId}</option>}
          {sources.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {onOpenComposition && <button type="button" className="desktop-project-button" disabled={!linked}
        onClick={() => onOpenComposition(element.compositionId)}>Open 2D Source</button>}
      {!linked && <small className={fields.fieldError} role="status">Choose a composition to restore this layer.</small>}
    </fieldset>
    <fieldset className={styles.properties} disabled={disabled}>
      <legend>Data Binding</legend>
      <label className={fields.control}>
        <span>Target parameter</span>
        <select value={parameterId ?? ''} aria-invalid={invalidParameter || undefined} onChange={event => {
          const nextId = event.currentTarget.value
          if (nextId && !parameters.some(parameter => parameter.id === nextId)) return
          onEdit('Bind UI Screen Parameter', current => current.kind === 'composition'
            && current.compositionId === element.compositionId && (current.parameterBinding?.parameterId ?? '') !== nextId
            ? { ...current, parameterBinding: nextId ? { source: 'player.health.ratio', parameterId: nextId } : undefined } : current)
        }}>
          <option value="">Source default</option>
          {invalidParameter && <option value={parameterId} disabled>Unavailable · {repairTarget?.name ?? parameterId}</option>}
          {parameters.map(parameter => <option key={parameter.id} value={parameter.id}>{parameter.name}</option>)}
        </select>
      </label>
      {invalidParameter ? <small className={fields.fieldError} role="status">
        The saved parameter is missing or incompatible. Choose a numeric parameter or clear the binding.
      </small> : <p className={styles.fieldHint}>Player health ratio drives the selected numeric parameter from 0 to 1.</p>}
    </fieldset>
    {dataFields && <GameHudDataFields fields={dataFields} source={source} link={element} disabled={disabled || !source}
      onChange={dataBindings => { onEdit('Bind HUD Game Data', current =>
        current.kind === 'composition' && current.compositionId === element.compositionId ? { ...current, dataBindings } : current) }} />}
    {dataFields && <GameHudPortFields fields={dataFields} source={source} link={element} disabled={disabled}
      onChange={link => { onEdit('Bind Motion HUD Port', current =>
        current.kind === 'composition' && current.compositionId === element.compositionId
          ? { ...current, eventBindings: link.eventBindings, commandBindings: link.commandBindings } : current) }} />}
  </>
}
