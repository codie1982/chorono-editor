import { GAME_COMPONENT_FIELDS, gameComponentFieldValue } from '../componentRegistry'
import type { EntityDefinition, GameComponent, Level, SceneEntity } from '../types'
import type { GameParameter, GameParameterSource, GameParameterValue } from './types'
import { isGameParameterValue } from './validation'

type ComponentReader = (actor: SceneEntity, definition?: EntityDefinition) => readonly GameComponent[]
type Resolution = { readonly value: GameParameterValue } | { readonly issue: string }

/** Resolve one Level snapshot. Reference chains read authored input values and
 * base components before Construction. The cache and DFS path are snapshot-local. */
export function gameParameterResolver(level: Level, definitions: readonly EntityDefinition[], components: ComponentReader) {
  const actors = new Map(level.entities.map(actor => [actor.id, actor]))
  const byDefinition = new Map(definitions.map(definition => [definition.id, definition]))
  const cache = new Map<string, Resolution>()
  const active = new Set<string>()
  const definitionOf = (actor: SceneEntity) => byDefinition.get(actor.definitionId ?? '')

  /** Return a typed source value, with units for numeric compatibility checks. */
  const readSource = (source: GameParameterSource, target: GameParameter): Resolution => {
    const actor = actors.get(source.actorId)
    if (!actor) return { issue: 'Source Actor is missing.' }
    if (source.kind === 'parameter') {
      const field = definitionOf(actor)?.parameters?.fields.find(item => item.id === source.parameterId)
      if (!field?.exposed || field.type !== target.type
        || (field.type === 'number' && target.type === 'number' && field.unit !== target.unit)) {
        return { issue: 'Source parameter is missing or has an incompatible type or unit.' }
      }
      return read(actor, field)
    }
    const field = GAME_COMPONENT_FIELDS[source.field]
    if (target.type !== 'number' || field.kind !== 'number' || field.unit !== target.unit) {
      return { issue: 'Source component field has an incompatible type or unit.' }
    }
    const component = components(actor, definitionOf(actor)).find(item => item.type === field.role)
    if (!component) return { issue: 'Source component is missing.' }
    const value = gameComponentFieldValue(component, source.field)
    return typeof value === 'number' ? { value } : { issue: 'Source component field has no numeric value.' }
  }

  /** Resolve a field and retain the first specific diagnostic for repair. */
  function read(actor: SceneEntity, field: GameParameter): Resolution {
    const key = `${actor.id}/${field.id}`
    const cached = cache.get(key)
    if (cached) return cached
    if (active.has(key) || active.size >= 128) return { issue: 'Cyclic or overly deep Actor parameter link.' }
    active.add(key)
    const input = actor.parameterInputs?.find(item => item.id === field.id)
    const result = field.exposed && input?.kind === 'source'
      ? readSource(input.source, field)
      : { value: field.exposed && input?.kind === 'value' ? input.value : field.defaultValue }
    const checked = 'issue' in result ? result : !isGameParameterValue(field, result.value)
      ? { issue: 'Value is outside the parameter type, choices or bounds.' }
      : field.type === 'actor' && typeof result.value === 'string' && !actors.has(result.value)
        ? { issue: 'Referenced Actor is missing.' } : result
    active.delete(key)
    cache.set(key, checked)
    return checked
  }

  return { read, readSource }
}
