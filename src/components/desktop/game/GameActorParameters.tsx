'use client'

import { useMemo, useState } from 'react'
import { GAME_COMPONENT_FIELDS, GAME_COMPONENT_FIELD_IDS } from '@/lib/game/componentRegistry'
import { setGameParameterInput } from '@/lib/game/parameters/authoring'
import { gameParameterResolver } from '@/lib/game/parameters/resolve'
import type { GameParameter, GameParameterInput, GameParameterSource } from '@/lib/game/parameters/types'
import { isGameParameterValue } from '@/lib/game/parameters/validation'
import { resolveGameComponents } from '@/lib/game/project'
import type { GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import { GameParameterValueField } from './GameParameterFields'
import type { GameSourceEdit } from './gameAuthoring'
import styles from './gameWorkspace.module.css'

/** Encode a selector key from stable IDs. Stored links keep the typed record. */
function sourceKey(source: GameParameterSource): string {
  return `${source.actorId}/${source.kind}/${source.kind === 'parameter' ? source.parameterId : source.field}`
}

/** Edit parameter inputs in the Actor's existing command and Undo scope. */
export function GameActorParameters({ source, level, actor, disabled, onEdit }: {
  source: GameProjectSourceV1; level: Level; actor: SceneEntity; disabled: boolean; onEdit: GameSourceEdit
}) {
  const definitions = useMemo(() => new Map(source.definitions.map(item => [item.id, item])), [source.definitions])
  const fields = definitions.get(actor.definitionId ?? '')?.parameters?.fields.filter(field => field.exposed) ?? []
  const resolver = useMemo(() => gameParameterResolver(level, source.definitions, resolveGameComponents), [level, source.definitions])
  const [error, setError] = useState<string>()
  if (!fields.length && !actor.parameterInputs?.length) return null

  /** Commit a literal, link or reset as one edit. Keep the previous input on rejection. */
  const save = (id: string, input?: GameParameterInput) => {
    try {
      const result = onEdit('Set Actor parameter', current => {
        if (!current) throw new Error('The Game source is unavailable.')
        return setGameParameterInput(current, level.id, actor.id, id, input)
      })
      setError(result === false ? 'Could not apply this parameter input.' : undefined)
      return result
    } catch (cause) {
      setError((cause as Error).message)
      return false
    }
  }

  /** Factor source labels from actual selectable, type-compatible values. */
  const optionsFor = (field: GameParameter) => level.entities.flatMap(owner => {
    const matches: { source: GameParameterSource; label: string }[] = []
    for (const item of definitions.get(owner.definitionId ?? '')?.parameters?.fields ?? []) {
      if (!item.exposed || item.type !== field.type || (actor.id === owner.id && field.id === item.id)) continue
      matches.push({ source: { kind: 'parameter', actorId: owner.id, parameterId: item.id }, label: `${owner.name} · ${item.name}` })
    }
    if (field.type === 'number') {
      const roles = new Set(resolveGameComponents(owner, definitions.get(owner.definitionId ?? '')).map(item => item.type))
      for (const key of GAME_COMPONENT_FIELD_IDS) {
        const info = GAME_COMPONENT_FIELDS[key]
        if (info.kind === 'number' && info.unit === field.unit && roles.has(info.role)) matches.push({
          source: { kind: 'component', actorId: owner.id, field: key as Extract<GameParameterSource, { kind: 'component' }>['field'] },
          label: `${owner.name} · ${info.label}`,
        })
      }
    }
    return matches.filter(option => {
      const result = resolver.readSource(option.source, field)
      return 'value' in result && isGameParameterValue(field, result.value)
    })
  })
  return <fieldset className={styles.fields}>
    <legend>Parameters</legend>
    {fields.map(field => {
      const input = actor.parameterInputs?.find(item => item.id === field.id)
      const result = resolver.read(actor, field)
      const value = 'value' in result ? result.value : field.defaultValue
      const options = optionsFor(field)
      const selected = input?.kind === 'source' ? sourceKey(input.source) : input?.kind === 'value' ? 'local' : ''
      const displayValue = field.type === 'option' ? field.options.find(item => item.id === value)?.name
        : field.type === 'actor' ? level.entities.find(item => item.id === value)?.name : String(value)
      return <fieldset className={styles.fields} key={field.id}>
        <legend>{field.name}</legend>
        <label className={styles.field}><span>Input</span>
          <select className={styles.input} aria-label={`${field.name} input`} value={selected} disabled={disabled}
            onChange={event => {
              const next = event.currentTarget.value
              if (!next) { save(field.id); return }
              if (next === 'local') { save(field.id, { id: field.id, kind: 'value', value }); return }
              const link = options.find(item => sourceKey(item.source) === next)
              if (link) save(field.id, { id: field.id, kind: 'source', source: link.source })
            }}>
            <option value="">Definition default</option>
            <option value="local">Instance value</option>
            {input?.kind === 'source' && !options.some(item => sourceKey(item.source) === selected)
              && <option value={selected}>Missing or incompatible source</option>}
            {options.length > 0 && <optgroup label="Bind source">
              {options.map(item => <option key={sourceKey(item.source)} value={sourceKey(item.source)}>{item.label}</option>)}
            </optgroup>}
          </select>
        </label>
        {input?.kind === 'value' && <GameParameterValueField field={field} label={`${field.name} value`} value={input.value} actors={level.entities}
          disabled={disabled} onChange={next => save(field.id, { id: field.id, kind: 'value', value: next })} />}
        {'issue' in result ? <p role="status">{result.issue}</p>
          : <output aria-label={`${field.name} resolved value`}>{displayValue ?? 'None'}{field.type === 'number' && field.unit ? ` ${field.unit}` : ''}</output>}
        {input && <button className="desktop-project-button" type="button" disabled={disabled}
          onClick={() => save(field.id)}>Reset {field.name} to Definition</button>}
      </fieldset>
    })}
    {actor.parameterInputs?.filter(input => !fields.some(field => field.id === input.id)).map(input => <div key={input.id}>
      <p>Unavailable parameter · {input.id}</p>
      <button className="desktop-project-button" type="button" disabled={disabled} onClick={() => save(input.id)}>Clear input</button>
    </div>)}
    {error && <p role="alert">{error}</p>}
  </fieldset>
}
